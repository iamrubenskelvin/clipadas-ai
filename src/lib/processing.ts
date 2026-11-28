import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { youtubeVideoId } from "./clipadas";

export type ProcessingJob = Database["public"]["Tables"]["processing_jobs"]["Row"];
export const MAX_LIVE_SECONDS = 15 * 60 * 60;
export const jobIdentity = z.object({ job_id: z.string().uuid() });
export const enqueueSchema = z.discriminatedUnion("source_type", [
  z.object({ source_type: z.literal("r2_upload"), project_id: z.string().uuid() }),
  z.object({ source_type: z.literal("youtube_url"), url: z.string().min(1).max(2048).refine((s) => !!youtubeVideoId(s), "Link do YouTube inválido."), duration_seconds: z.number().int().min(5).max(MAX_LIVE_SECONDS), channel: z.string().trim().min(1).max(256), authorized: z.literal(true), request_id: z.string().uuid() }),
]);
export const JOB_STEPS = ["queued", "downloading", "chunking", "transcribing", "analyzing_ai", "rendering", "completed", "failed"] as const;
export const JOB_LABELS: Record<string, string> = { queued: "Na fila", downloading: "Baixando live", chunking: "Dividindo em blocos", transcribing: "Transcrevendo", analyzing_ai: "Analisando com IA", rendering: "Renderizando cortes", completed: "Concluído", failed: "Falhou" };
export function jobCanRetry(job: Pick<ProcessingJob, "status" | "pause_reason">) { return job.status === "failed" && !job.pause_reason; }
export function progressIsForward(job: Pick<ProcessingJob, "progress_percent" | "completed_chunks" | "status">, next: { progress_percent: number; completed_chunks: number; status: string }) {
  return next.progress_percent >= job.progress_percent && next.completed_chunks >= job.completed_chunks && JOB_STEPS.indexOf(next.status as typeof JOB_STEPS[number]) >= JOB_STEPS.indexOf(job.status as typeof JOB_STEPS[number]);
}