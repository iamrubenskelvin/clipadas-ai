/** A single spoken word with its real start/end seconds in the source video (from Whisper word alignment). */
export interface CueWord { text: string; start: number; end: number }
/** `words` exists only when the recognizer provided real per-word times; imported SRT/VTT cues have none. */
export interface TranscriptCue { id: number; start: number; end: number; text: string; words?: CueWord[] }

/** Applies an edited caption text; keeps real word times only when the word count is unchanged, never invents new ones. */
export function editCueText(cue: TranscriptCue, text: string): TranscriptCue {
  const { words, ...rest } = cue;
  const tokens = text.split(/\s+/).filter(Boolean);
  if (words && tokens.length === words.length) return { ...rest, text, words: words.map((word, index) => ({ ...word, text: tokens[index] ?? word.text })) };
  return { ...rest, text };
}

export function subtitleTime(raw: string): number | null {
  const match = /^(?:(\d{2,}):)?(\d{2}):(\d{2})[.,](\d{3})$/.exec(raw.trim());
  if (!match) return null;
  const hours = Number(match[1] ?? 0), minutes = Number(match[2]), seconds = Number(match[3]), millis = Number(match[4]);
  if (minutes >= 60 || seconds >= 60) return null;
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

export function validateCues(cues: TranscriptCue[], duration: number): TranscriptCue[] {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("A duração do vídeo é inválida.");
  if (!cues.length) throw new Error("Nenhuma transcrição com horários disponível. Envie um arquivo SRT ou VTT correspondente ao vídeo.");
  let previousStart = -1;
  const ids = new Set<number>();
  for (const cue of cues) {
    if (!Number.isInteger(cue.id) || ids.has(cue.id) || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start < 0 || cue.end <= cue.start || cue.end > duration + 0.05 || cue.start < previousStart || !cue.text.trim()) {
      throw new Error("A transcrição contém horários inválidos, fora de ordem ou além do vídeo. Confira se corresponde ao arquivo enviado.");
    }
    ids.add(cue.id); previousStart = cue.start;
  }
  return cues;
}

export function parseTranscript(raw: string, duration: number): TranscriptCue[] {
  const normalized = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) return validateCues([], duration);
  const cues: TranscriptCue[] = [];
  for (const block of normalized.split(/\n[ \t]*\n/)) {
    const lines = block.split("\n");
    const first = lines[0] ?? "";
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(first)) continue;
    const index = lines.findIndex((line) => line.includes("-->"));
    if (index < 0) throw new Error("Arquivo sem marcações SRT/VTT válidas.");
    const timeLine = lines[index] ?? "";
    const [startText = "", endAndSettings = ""] = timeLine.split("-->");
    const endText = endAndSettings.trim().split(/\s+/)[0] ?? "";
    const start = subtitleTime(startText), end = subtitleTime(endText);
    const text = lines.slice(index + 1).join(" ").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();
    if (start === null || end === null || !text) throw new Error("Uma legenda tem tempo ou texto inválido.");
    cues.push({ id: cues.length + 1, start, end, text });
  }
  return validateCues(cues, duration);
}
/** Analysis needs real timed cues; without them the video is only saved (future: automatic transcription). */
export const TRANSCRIPT_REQUIRED_MESSAGE = "Vídeo salvo. A transcrição é necessária para analisar os melhores momentos: importe um SRT/VTT deste vídeo para continuar.";
export function hasTranscript(cues: readonly TranscriptCue[]): boolean { return cues.length > 0; }
