import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import type { Database, Json } from "@/integrations/supabase/types";
import type { workerSchema } from "./processing-worker";
import { progressIsForward } from "./processing";
import { handleR2Multipart } from "./r2-multipart.server";
import { selectionsToClips } from "./analysis";

export async function handleProcessingWorker(data: z.infer<typeof workerSchema>, admin: SupabaseClient<Database>, encryption: string) {
  if (data.action === "claim") {
    const claimed = await admin.rpc("claim_processing_job", { p_job: data.job_id, p_owner: data.user_id });
    if (claimed.error || !claimed.data) return Response.json({ message: "Trabalho já em execução, pausado ou encerrado." }, { status: 409 });
    const { data: job } = await admin.from("processing_jobs").select("revision,source_type,duration_seconds").eq("id", data.job_id).eq("user_id", data.user_id).single();
    return Response.json({ lease_token: claimed.data, ...job, max_chunks_per_run: 4, lease_minutes: 20 });
  }
  const { data: job } = await admin.from("processing_jobs").select("*").eq("id", data.job_id).eq("user_id", data.user_id).maybeSingle();
  if (!job || job.lease_token !== data.lease_token || job.revision !== data.revision || !job.lease_expires_at || new Date(job.lease_expires_at).getTime() <= Date.now() || job.pause_reason || ["completed", "failed"].includes(job.status)) return Response.json({ message: "Autorização do trabalho expirada ou atualização repetida." }, { status: 409 });
  const { data: project } = await admin.from("clipadas_projects").select("*").eq("id", job.project_id).eq("user_id", data.user_id).maybeSingle();
  if (!project || project.original_deleted_at || project.original_delete_pending) return Response.json({ message: "Original indisponível." }, { status: 409 });
  if (data.action === "source") {
    const source = project.video_storage === "r2" ? await handleR2Multipart({ action: "get_signed_url", key: project.video_path }, data.user_id, admin, admin, encryption) : { url: job.source_ref };
    return Response.json({ ...source, project_id: project.id, duration_seconds: job.duration_seconds, channel: project.channel, clips: project.clips, cues: project.cues });
  }
  if (data.action === "attach_source") {
    if (job.source_type !== "youtube_url" || !data.key.startsWith(`temp/${data.user_id}/${job.id}/`)) return Response.json({ message: "Original não pertence ao trabalho." }, { status: 403 });
    const item = await admin.from("r2_uploads").select("id,status,purpose,project_id").eq("object_key", data.key).eq("user_id", data.user_id).maybeSingle();
    if (!item.data || item.data.status !== "complete" || item.data.purpose !== "source" || (item.data.project_id && item.data.project_id !== project.id)) return Response.json({ message: "Conclua o envio do original deste trabalho." }, { status: 409 });
    const linked = await admin.from("r2_uploads").update({ project_id: project.id }).eq("id", item.data.id).eq("user_id", data.user_id);
    if (linked.error) throw new Error("Não foi possível vincular o original.");
    const saved = await admin.from("clipadas_projects").update({ video_path: data.key, video_storage: "r2" }).eq("id", project.id).eq("user_id", data.user_id).eq("original_delete_pending", false).is("original_deleted_at", null);
    if (saved.error) throw new Error("Não foi possível salvar o original.");
    return Response.json({ attached: true, revision: data.revision });
  }
  if (data.action === "multipart") {
    const op = data.operation;
    // The worker can only render registered clips of this job, not delete sources or touch other projects.
    const sourceInit = op.action === "init_multipart" && !op.projectId && job.source_type === "youtube_url" && op.requestId === job.id;
    if (["delete_object", "cleanup_project", "register_source"].includes(op.action) || (op.action === "init_multipart" && op.projectId !== project.id && !sourceInit)) return Response.json({ message: "Operação não permitida." }, { status: 403 });
    if ("key" in op) {
      const item = await admin.from("r2_uploads").select("project_id,purpose").eq("object_key", op.key).eq("user_id", data.user_id).maybeSingle();
      const sourcePart = job.source_type === "youtube_url" && op.key.startsWith(`temp/${data.user_id}/${job.id}/`) && item.data?.purpose === "source" && (!item.data.project_id || item.data.project_id === project.id);
      if (!item.data || !sourcePart && (item.data.project_id !== project.id || item.data.purpose !== "clip")) return Response.json({ message: "Arquivo não pertence ao trabalho." }, { status: 403 });
    }
    return Response.json(await handleR2Multipart(op, data.user_id, admin, admin, encryption));
  }
  if (data.action === "analysis") {
    const cues = data.cues.map(({ words, ...cue }) => ({ ...cue, ...(words ? { words } : {}) }));
    const clips = selectionsToClips(data.selections, cues, job.duration_seconds);
    if (!clips.length) throw new Error("Nenhum corte adequado encontrado na transcrição.");
    const saved = await admin.rpc("save_processing_analysis", { p_job: job.id, p_owner: data.user_id, p_lease: data.lease_token, p_revision: data.revision, p_cues: cues as unknown as Json, p_clips: clips as unknown as Json });
    if (saved.error || !saved.data) return Response.json({ message: "Atualização repetida ou expirada." }, { status: 409 });
    const latest = await admin.from("clipadas_projects").select("clips").eq("id", project.id).eq("user_id", data.user_id).single();
    return Response.json({ revision: data.revision + 1, clips: latest.data?.clips });
  }
  if (data.action === "complete") {
    const clips = project.clips as unknown as { id: string }[];
    const exports = project.r2_exports as Record<string, string>;
    if (!clips.length || !clips.every((clip) => typeof exports[clip.id] === "string")) return Response.json({ message: "Salve todos os cortes finais antes de concluir." }, { status: 409 });
    for (const clip of clips) {
      const key = exports[clip.id]; if (!key) throw new Error("Corte indisponível.");
      await handleR2Multipart({ action: "get_signed_url", key }, data.user_id, admin, admin, encryption);
    }
  }
  const next = data.action === "progress" ? { status: data.status, progress_percent: data.progress_percent, total_chunks: data.total_chunks, completed_chunks: data.completed_chunks, label: data.current_step_label } : data.action === "complete" ? { status: "completed", progress_percent: 100, total_chunks: job.total_chunks, completed_chunks: job.total_chunks, label: "Cortes prontos" } : { status: "failed", progress_percent: job.progress_percent, total_chunks: job.total_chunks, completed_chunks: job.completed_chunks, label: "Processamento interrompido" };
  if (!progressIsForward(job, next) || next.completed_chunks > next.total_chunks) return Response.json({ message: "Progresso inválido." }, { status: 409 });
  const advanced = await admin.rpc("advance_processing_job", { p_job: job.id, p_owner: data.user_id, p_lease: data.lease_token, p_revision: data.revision, p_status: next.status, p_progress: next.progress_percent, p_total: next.total_chunks, p_completed: next.completed_chunks, p_label: next.label, ...(data.action === "fail" ? { p_error: data.error_message, ...(data.pause_reason ? { p_pause: data.pause_reason } : {}) } : {}) });
  return advanced.error || !advanced.data ? Response.json({ message: "Atualização repetida ou expirada." }, { status: 409 }) : Response.json({ revision: data.revision + 1 });
}