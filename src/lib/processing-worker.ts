import { z } from "zod";
import { multipartSchema } from "./r2-multipart";
import { selectionSchema } from "./analysis";

const identity = { job_id: z.string().uuid(), user_id: z.string().uuid() };
const lease = { ...identity, lease_token: z.string().uuid(), revision: z.number().int().nonnegative() };
const cue = z.object({ id: z.number().int(), start: z.number().nonnegative(), end: z.number().positive(), text: z.string().max(10000), words: z.array(z.object({ text: z.string().max(512), start: z.number().nonnegative(), end: z.number().positive() })).max(5000).optional() });
export const workerSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim"), ...identity }),
  z.object({ action: z.literal("source"), ...lease }),
  z.object({ action: z.literal("attach_source"), ...lease, key: z.string().min(1).max(1024) }),
  z.object({ action: z.literal("progress"), ...lease, status: z.enum(["downloading", "chunking", "transcribing", "analyzing_ai", "rendering"]), progress_percent: z.number().int().min(0).max(99), total_chunks: z.number().int().min(0).max(10000), completed_chunks: z.number().int().min(0).max(10000), current_step_label: z.string().trim().min(1).max(256) }),
  z.object({ action: z.literal("analysis"), ...lease, cues: z.array(cue).max(200000), selections: selectionSchema.shape.selections.max(500) }),
  z.object({ action: z.literal("multipart"), ...lease, operation: multipartSchema }),
  z.object({ action: z.literal("complete"), ...lease }),
  z.object({ action: z.literal("fail"), ...lease, error_message: z.string().trim().min(1).max(1000), pause_reason: z.enum(["credits", "policy", "provider_access", "content_refusal", "rate_limit"]).nullable().default(null) }),
]);
export async function verifyWorkerToken(provided: string, expected: string) {
  if (!provided || expected.length < 32) return false;
  const digest = (s: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  const [a, b] = await Promise.all([digest(provided), digest(expected)]);
  const left = new Uint8Array(a), right = new Uint8Array(b);
  let difference = 0; for (let index = 0; index < left.length; index++) difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  return difference === 0;
}