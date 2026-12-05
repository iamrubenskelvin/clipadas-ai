import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Loader2, RotateCcw, Film, XCircle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { dispatchJob, retryJob, cancelJob, deleteJob } from "@/lib/processing.functions";
import { JOB_LABELS, jobCanRetry } from "@/lib/processing";
import { useProcessingJobs, refreshCompletedProject } from "@/hooks/use-processing-jobs";

export function ProcessingJobs({ projectId }: { projectId?: string }) {
  const jobs = useProcessingJobs();
  const retry = useServerFn(retryJob);
  const dispatch = useServerFn(dispatchJob);
  const cancel = useServerFn(cancelJob);
  const remove = useServerFn(deleteJob);
  const [busy, setBusy] = useState<string | null>(null);
  const list = (jobs.data ?? []).filter((job) => !projectId || job.project_id === projectId);

  async function act(id: string, action: "retry" | "dispatch" | "cancel" | "delete") {
    setBusy(id);
    try {
      const fn =
        action === "retry" ? retry :
        action === "dispatch" ? dispatch :
        action === "cancel" ? cancel :
        remove;
      const result = await fn({ data: { job_id: id } });
      toast(result.message);
      await jobs.refetch();
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : "Não foi possível atualizar o trabalho.");
    } finally {
      setBusy(null);
    }
  }

  if (jobs.error) return <p role="alert" className="text-destructive text-sm">{jobs.error.message}</p>;
  if (!list.length) return null;

  return (
    <section aria-label="Fila de processamento" className="w-full border-y border-edge py-4 space-y-4">
      <h2 className="font-display font-semibold">Processamento de lives</h2>
      {list.map((job) => {
        const isActive = job.status !== "completed" && job.status !== "failed";
        return (
          <div key={job.id} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Film className="w-4 h-4 text-cyan" />
              <span className="min-w-0 break-all flex-1">
                {JOB_LABELS[job.status]} · {job.source_type === "youtube_url" ? "YouTube" : "Vídeo R2"}
              </span>
              <span className="font-semibold text-cyan">{job.progress_percent}%</span>
            </div>
            <p role="status" className="text-xs text-muted-foreground">
              {job.current_step_label}
              {job.total_chunks > 0 ? ` · ${job.completed_chunks} de ${job.total_chunks} blocos` : ""}
            </p>
            <progress className="w-full h-2 accent-cyan" aria-label="Progresso do processamento" max={100} value={job.progress_percent} />
            {job.error_message && <p role="alert" className="text-destructive text-xs">{job.error_message}</p>}
            {job.pause_reason && <p className="text-pink text-xs">Bloqueio: {job.pause_reason}. Resolva a causa antes de enviar uma nova solicitação.</p>}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isActive && (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy === job.id}
                  onClick={() => void act(job.id, "cancel")}
                >
                  {busy === job.id ? <Loader2 className="animate-spin" /> : <XCircle />}
                  Cancelar
                </Button>
              )}
              {(jobCanRetry(job) || (job.status === "queued" && !job.dispatched_at)) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === job.id}
                  onClick={() => void act(job.id, job.status === "failed" ? "retry" : "dispatch")}
                >
                  {busy === job.id ? <Loader2 className="animate-spin" /> : <RotateCcw />}
                  {job.status === "failed" ? "Tentar novamente" : "Enviar ao processador"}
                </Button>
              )}
              {job.status === "completed" && (
                <Button asChild size="sm" variant="outline">
                  <Link
                    to="/fila"
                    onClick={() => void refreshCompletedProject(job.project_id).catch(() => toast.error("Não foi possível abrir os cortes."))}
                  >
                    Revisar cortes
                  </Link>
                </Button>
              )}
              {!isActive && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === job.id}
                  onClick={() => void act(job.id, "delete")}
                >
                  {busy === job.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
                  Remover
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
