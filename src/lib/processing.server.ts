import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Client = SupabaseClient<Database>;
export async function dispatchProcessingJob(admin: Client, jobId: string, owner: string, url: string | undefined, token: string | undefined) {
  const { data: job, error } = await admin.from("processing_jobs").select("id,status,dispatched_at,pause_reason").eq("id", jobId).eq("user_id", owner).maybeSingle();
  if (error || !job) throw new Error("Trabalho não encontrado na sua conta.");
  if (job.status !== "queued" || job.dispatched_at || job.pause_reason) return { dispatched: false, message: "Trabalho já enviado ou encerrado." };
  if (!url || !token) {
    await admin.from("processing_jobs").update({ current_step_label: "Aguardando conexão do processador externo", updated_at: new Date().toISOString() }).eq("id", jobId).eq("user_id", owner).eq("status", "queued");
    return { dispatched: false, message: "Live salva na fila. O processador externo ainda não está conectado." };
  }
  const target = new URL(url);
  if (target.protocol !== "https:" || target.username || target.password) throw new Error("A conexão do processador precisa usar HTTPS.");
  const reserved = await admin.from("processing_jobs").update({ dispatched_at: new Date().toISOString(), current_step_label: "Enviado ao processador", updated_at: new Date().toISOString() }).eq("id", jobId).eq("user_id", owner).eq("status", "queued").is("dispatched_at", null).select("id").maybeSingle();
  if (reserved.error) throw new Error("Não foi possível enviar o trabalho.");
  if (!reserved.data) return { dispatched: false, message: "Trabalho já enviado." };
  try {
    const response = await fetch(target, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ job_id: jobId, user_id: owner }),
      signal: AbortSignal.timeout(45000),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.error("[dispatchProcessingJob] Worker rejeitou chamada:", response.status, errBody);
      throw new Error("dispatch-rejected");
    }
    return { dispatched: true, message: "Live enviada para processamento em segundo plano." };
  } catch (err) {
    console.error("[dispatchProcessingJob] Falha ao enviar para o worker:", {
      url: target.toString(),
      jobId,
      error: err instanceof Error ? err.message : String(err),
    });
    // An unknown delivery is never automatically replayed. The owner can explicitly retry.
    const failed = await admin
      .from("processing_jobs")
      .update({
        status: "failed",
        error_message: "Não foi possível confirmar o envio ao processador. Verifique o serviço antes de tentar novamente.",
        current_step_label: "Falha ao enviar",
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", owner)
      .eq("status", "queued");
    if (failed.error) throw new Error("Não foi possível registrar a falha do processador.");
    return { dispatched: false, message: "Falha ao enviar. O vídeo continua salvo." };
  }
export async function enqueueR2Job(admin: Client, owner: string, projectId: string, source: string, duration: number) {
  const created = await admin.rpc("enqueue_processing_job", { p_owner: owner, p_project: projectId, p_type: "r2_upload", p_ref: source, p_duration: Math.ceil(duration) });
  if (created.error || !created.data) throw new Error("O vídeo foi salvo, mas não foi possível adicioná-lo à fila. Abra o projeto e tente novamente.");
  await dispatchProcessingJob(admin, created.data, owner, process.env["WORKER_WEBHOOK_URL"], process.env["WORKER_AUTH_TOKEN"]);
  return created.data;
}
