import type { CueWord, TranscriptCue } from "../transcript";

/** A Whisper segment with timestamps relative to its audio window. */
export interface WindowChunk { text: string; timestamp: [number, number | null] }

/** Turns real Whisper segments (offset by their window start) into ordered, valid cues; drops empty or non-speech-only segments. */
export function chunksToCues(windows: { offset: number; windowEnd: number; chunks: WindowChunk[] }[], duration: number): TranscriptCue[] {
  const cues: TranscriptCue[] = [];
  let lastEnd = 0;
  for (const window of windows) {
    for (const chunk of window.chunks) {
      const text = chunk.text.trim();
      if (!text || /^[[(].*[\])]$/.test(text) && /blank|música|music|silêncio/i.test(text)) continue;
      let start = window.offset + chunk.timestamp[0];
      let end = chunk.timestamp[1] === null ? window.windowEnd : window.offset + chunk.timestamp[1];
      start = Math.max(start, lastEnd, 0); end = Math.min(end, duration, window.windowEnd);
      if (!(end > start)) continue;
      cues.push({ id: cues.length + 1, start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000, text });
      lastEnd = end;
    }
  }
  return cues;
}

const NON_SPEECH = /^[[(].*[\])]$/;
const r3 = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Turns real Whisper word chunks (offset by their window start) into sentence-sized cues that keep each word's
 * aligned start/end. Grouping only decides where a cue breaks; it never creates or moves word times beyond keeping them ordered.
 */
export function wordsToCues(windows: { offset: number; windowEnd: number; chunks: WindowChunk[] }[], duration: number, limits = { maxWords: 10, maxSeconds: 6, gap: 0.8 }): TranscriptCue[] {
  const words: CueWord[] = [];
  let lastEnd = 0;
  for (const window of windows) {
    for (const chunk of window.chunks) {
      const text = chunk.text.trim();
      if (!text || NON_SPEECH.test(text)) continue;
      const start = Math.max(window.offset + chunk.timestamp[0], lastEnd, 0);
      const end = Math.min(chunk.timestamp[1] === null ? window.windowEnd : window.offset + chunk.timestamp[1], duration, window.windowEnd);
      if (end < start) continue;
      words.push({ text, start: r3(start), end: r3(end) });
      lastEnd = end;
    }
  }
  const cues: TranscriptCue[] = [];
  let group: CueWord[] = [];
  const flush = () => {
    const first = group[0], last = group[group.length - 1];
    if (first && last && last.end > first.start) cues.push({ id: cues.length + 1, start: first.start, end: last.end, text: group.map((word) => word.text).join(" "), words: group });
    group = [];
  };
  for (const word of words) {
    const first = group[0], previous = group[group.length - 1];
    if (first && previous && (group.length >= limits.maxWords || word.start - previous.end > limits.gap || word.end - first.start > limits.maxSeconds || /[.!?…]$/.test(previous.text))) flush();
    group.push(word);
  }
  flush();
  return cues;
}
