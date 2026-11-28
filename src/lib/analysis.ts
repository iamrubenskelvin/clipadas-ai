import { z } from "zod";
import { WATERMARK_DEFAULT, type Clip } from "./clipadas";
import { trimError } from "./clip-media";
import { validateCues, type TranscriptCue } from "./transcript";

export const PREFERRED_CLIP_MIN = 30;
export const PREFERRED_CLIP_MAX = 60;

export const selectionSchema = z.object({
  selections: z.array(z.object({ startCueId: z.number().int(), endCueId: z.number().int(), title: z.string(), reason: z.string(), relevance: z.number().int().min(0).max(100), durationJustification: z.string().trim().min(1).nullable() }).strict()),
}).strict();
export type Selection = z.infer<typeof selectionSchema>["selections"][number];

export function selectionsToClips(selections: Selection[], cues: TranscriptCue[], duration: number): Clip[] {
  validateCues(cues, duration);
  const candidates: Clip[] = selections.map((selection) => {
    selectionSchema.shape.selections.element.parse(selection);
    const startIndex = cues.findIndex((cue) => cue.id === selection.startCueId);
    const endIndex = cues.findIndex((cue) => cue.id === selection.endCueId);
    const first = cues[startIndex], last = cues[endIndex];
    if (!first || !last || endIndex < startIndex || !selection.title.trim() || !selection.reason.trim()) throw new Error("A IA retornou uma seleção sem evidência válida na transcrição.");
    const error = trimError(first.start, last.end, duration);
    if (error) throw new Error(`Seleção da IA inválida: ${error}`);
    const outsidePreferred = last.end - first.start < PREFERRED_CLIP_MIN || last.end - first.start > PREFERRED_CLIP_MAX;
    const justification = selection.durationJustification?.trim();
    if (outsidePreferred && !justification) throw new Error("Seleção da IA inválida: cortes fora de 30–60 segundos precisam de justificativa contextual.");
    const captions = cues.slice(startIndex, endIndex + 1).map((cue) => ({ ...cue }));
    return { id: crypto.randomUUID(), title: selection.title.trim(), reason: outsidePreferred ? `${selection.reason.trim()} Justificativa da duração: ${justification}` : selection.reason.trim(), relevance: selection.relevance, start: first.start, end: last.end, captions,
      caption: "", hashtags: "", subtitle: captions.flatMap((cue) => cue.text.split(/\s+/)), socials: ["tiktok", "reels", "shorts"], slot: null, status: "pending", watermark: WATERMARK_DEFAULT, thumb: 0, kind: "serio", censor: false };
  });
  // Keep the strongest evidence-backed selection when >=80% of the shorter cut is shared.
  const kept: Clip[] = [];
  for (const candidate of candidates.sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0))) {
    const redundant = kept.some((clip) => {
      const overlap = Math.max(0, Math.min(clip.end, candidate.end) - Math.max(clip.start, candidate.start));
      return overlap / Math.min(clip.end - clip.start, candidate.end - candidate.start) >= 0.8;
    });
    if (!redundant) kept.push(candidate);
  }
  return kept.sort((a, b) => a.start - b.start);
}

export function providerFailure(status: number, body: string): { status: number; message: string; persistentDenial: boolean } {
  // A provider outage is not an app/transform failure and must never block later attempts.
  if (status >= 500 && status <= 599) return {
    status: 503,
    message: "O serviço de IA está temporariamente indisponível. Seu vídeo e sua transcrição continuam salvos. Tente analisar novamente em alguns minutos.",
    persistentDenial: false,
  };
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { parsed = null; }
  const root = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  const nested = root["error"] && typeof root["error"] === "object" ? root["error"] as Record<string, unknown> : {};
  const message = String(root["message"] ?? nested["message"] ?? (typeof root["error"] === "string" ? root["error"] : "O serviço de IA não concluiu a análise."));
  const type = String(root["type"] ?? nested["type"] ?? "");
  const workspaceBlock = ["credit_limit_reached", "ai_disabled", "model_vendor_not_enabled", "model_requires_retention_consent", "provider_not_available_in_region"].includes(type);
  return { status, message, persistentDenial: status === 403 && !workspaceBlock };
}