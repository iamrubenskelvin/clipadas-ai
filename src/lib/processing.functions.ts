import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enqueueSchema, jobIdentity, MAX_LIVE_SECONDS, jobCanRetry } from "./processing";
import { youtubeVideoId } from "./clipadas";
import { dispatchProcessingJob, enqueueR2Job } from "./processing.server";

export const enqueueJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(enqueueSchema).handler(async ({ data, context }) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (data.source_type === "r2_upload") {
    const { data: project } = await context.supabase.from("clipadas_projects").select("*").eq("id", data.project_id).eq("user_id", context.userId).maybeSingle();
    if (!project || project.video_storage !== "r2" || project.original_deleted_at || project.original_delete_pending || project.duration > MAX_LIVE_SECONDS) throw new Error("Original indisponível ou live acima de 15 horas.");
    return { job_id: await enqueueR2Job(supabaseAdmin, context.userId, project.id, project.video_path, project.duration), project_id: project.id };
  }
  const videoId = youtubeVideoId(data.url);
  if (!videoId) throw new Error("Link do YouTube inválido.");
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const { data: existing } = await context.supabase.from("clipadas_projects").select("id,video_path").eq("id", data.request_id).eq("user_id", context.userId).maybeSingle();
  if (existing && existing.video_path !== url) throw new Error("Este envio pertence a outra live.");
  if (!existing) {
    const saved = await context.supabase.from("clipadas_projects").insert({ id: data.request_id, user_id: context.userId, video_path: url, video_storage: "youtube", video_name: `YouTube · ${videoId}`, channel: data.channel, duration: data.duration_seconds });
    if (saved.error && saved.error.code !== "23505") throw new Error("Não foi possível salvar a live.");
  }
  const created = await supabaseAdmin.rpc("enqueue_processing_job", { p_owner: context.userId, p_project: data.request_id, p_type: "youtube_url", p_ref: url, p_duration: data.duration_seconds });
  if (created.error || !created.data) throw new Error("Não foi possível adicionar a live à fila.");
  await dispatchProcessingJob(supabaseAdmin, created.data, context.userId, process.env["WORKER_WEBHOOK_URL"], process.env["WORKER_AUTH_TOKEN"]);
  return { job_id: created.data, project_id: data.request_id };
});

export const dispatchJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(jobIdentity).handler(async ({ data, context }) => {
  const { data: job } = await context.supabase.from("processing_jobs").select("id").eq("id", data.job_id).eq("user_id", context.userId).maybeSingle();
  if (!job) throw new Error("Trabalho não encontrado na sua conta.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return dispatchProcessingJob(supabaseAdmin, job.id, context.userId, process.env["WORKER_WEBHOOK_URL"], process.env["WORKER_AUTH_TOKEN"]);
});

export const retryJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(jobIdentity).handler(async ({ data, context }) => {
  const { data: job } = await context.supabase.from("processing_jobs").select("*").eq("id", data.job_id).eq("user_id", context.userId).maybeSingle();
  if (!job || !jobCanRetry(job)) throw new Error("Este trabalho não pode ser reiniciado. Resolva o bloqueio indicado antes de um novo envio.");
  const { data: project } = await context.supabase.from("clipadas_projects").select("original_deleted_at,original_delete_pending").eq("id", job.project_id).maybeSingle();
  if (!project || project.original_deleted_at || project.original_delete_pending) throw new Error("O vídeo original foi excluído.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const reset = await supabaseAdmin.from("processing_jobs").update({ status: "queued", progress_percent: 0, completed_chunks: 0, total_chunks: 0, current_step_label: "Aguardando processador", error_message: null, dispatched_at: null, lease_token: null, lease_expires_at: null, retry_count: job.retry_count + 1, revision: job.revision + 1, updated_at: new Date().toISOString() }).eq("id", job.id).eq("user_id", context.userId).eq("status", "failed").eq("revision", job.revision).select("id").maybeSingle();
  if (reset.error || !reset.data) throw new Error("O trabalho já foi alterado em outra sessão.");
  return dispatchProcessingJob(supabaseAdmin, job.id, context.userId, process.env["WORKER_WEBHOOK_URL"], process.env["WORKER_AUTH_TOKEN"]);
});

export const cancelJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(jobIdentity).handler(async ({ data, context }) => {
  const { data: job } = await context.supabase.from("processing_jobs").select("*").eq("id", data.job_id).eq("user_id", context.userId).maybeSingle();
  if (!job) throw new Error("Trabalho não encontrado na sua conta.");
  if (job.status === "completed" || job.status === "failed") {
    return { message: "Este processamento já foi encerrado." };
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const cancelled = await supabaseAdmin
    .from("processing_jobs")
    .update({
      status: "failed",
      current_step_label: "Cancelado pelo usuário",
      error_message: "Cancelado pelo usuário.",
      pause_reason: null,
      lease_token: null,
      lease_expires_at: null,
      revision: job.revision + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", job.id)
    .eq("user_id", context.userId)
    .eq("revision", job.revision)
    .select("id")
    .maybeSingle();

  if (cancelled.error || !cancelled.data) {
    throw new Error("Não foi possível cancelar agora. Atualize a página e tente novamente.");
  }
  return { message: "Processamento cancelado." };
});

export const deleteJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(jobIdentity).handler(async ({ data, context }) => {
  const { data: job } = await context.supabase.from("processing_jobs").select("id, status").eq("id", data.job_id).eq("user_id", context.userId).maybeSingle();
  if (!job) throw new Error("Trabalho não encontrado na sua conta.");
  if (job.status !== "completed" && job.status !== "failed") {
    throw new Error("Cancele o processamento antes de remover da lista.");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const removed = await supabaseAdmin.from("processing_jobs").delete().eq("id", job.id).eq("user_id", context.userId);
  if (removed.error) throw new Error("Não foi possível remover o trabalho.");
  return { message: "Item removido da fila." };
});
