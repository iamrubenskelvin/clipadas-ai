import type { Clip } from "./clipadas";
import type { TranscriptCue } from "./transcript";
export const VIDEO_WIDTH = 720;
export const VIDEO_HEIGHT = 1280;
export const FRAME_RATE = 30;
export const MIN_CLIP_DURATION = 5;
export const MAX_CLIP_DURATION = 180;

export function preciseTime(seconds: number) {
  const centis = Math.max(0, Math.round(seconds * 100));
  const minutes = Math.floor(centis / 6000);
  return `${String(minutes).padStart(2, "0")}:${String(Math.floor(centis / 100) % 60).padStart(2, "0")}.${String(centis % 100).padStart(2, "0")}`;
}

export function trimError(start: number, end: number, sourceDuration?: number) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0) return "Informe tempos válidos.";
  const duration = Math.round((end - start) * 100) / 100;
  if (duration < MIN_CLIP_DURATION) return "O corte precisa ter pelo menos 5 segundos.";
  if (duration > MAX_CLIP_DURATION) return "Máximo de 3 minutos por corte.";
  if (sourceDuration !== undefined && end > sourceDuration + 0.001) return "O fim ultrapassa a duração do vídeo.";
  return null;
}

export function captionFrame(_words: string[], time: number, cues: TranscriptCue[] = [], sourceStart = 0) {
  const cue = cues.find((item) => sourceStart + time >= item.start && sourceStart + time < item.end);
  const words = cue?.text.split(/\s+/).filter(Boolean) ?? [];
  return { words, active: words.length - 1, progress: 1 };
}

export function postText(clip: Pick<Clip, "title" | "caption" | "hashtags">) {
  return [clip.title, clip.caption, clip.hashtags].join("\n\n");
}

export function fileStem(title: string) {
  return title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "clipadas";
}

export function videoFormat(supported: (type: string) => boolean) {
  const types = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  const mime = types.find(supported);
  return mime ? { mime, extension: mime.startsWith("video/mp4") ? "mp4" : "webm" } : null;
}