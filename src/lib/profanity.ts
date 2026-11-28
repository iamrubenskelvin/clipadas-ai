import type { TranscriptCue } from "./transcript";

/**
 * Brazilian Portuguese swear words (normalized: lowercase, no accents). Matching is whole-word only,
 * so ordinary words that merely contain one (e.g. "computador", "cuidado", "disputa") are never hit.
 */
const WORDS = [
  "porra", "porras", "porrada", "caralho", "caralhos", "caralhinho", "carai", "caraio", "krl", "crl", "pqp",
  "merda", "merdas", "merdinha", "bosta", "bostas", "puta", "putas", "putaria", "puto", "putos", "putinha",
  "foda", "fodas", "foder", "fodase", "fodasse", "fodido", "fodida", "fudido", "fudida", "fuder", "fodeu", "fudeu",
  "cu", "cuzao", "cuzinho", "buceta", "bucetas", "bucetinha", "xoxota", "piroca", "cacete", "cacetes",
  "arrombado", "arrombada", "desgraca", "desgracado", "desgracada", "viado", "viadinho", "vagabundo", "vagabunda",
  "babaca", "otario", "otaria", "corno", "cornos", "cornao", "punheta", "punheteiro", "filhodaputa", "fdp", "vsf", "tnc",
];
const LIST = new Set(WORDS);
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "@": "a", "$": "s", "5": "s", "7": "t" };

/** Lowercase, accent-free form of a single token, with leet digits mapped and stretched letters ("porraaaa") collapsed. */
export function normalizeToken(token: string): string {
  const base = token.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[01345@$7]/g, (c) => LEET[c] ?? c).replace(/[^a-z]/g, "");
  return base;
}

function collapse(word: string) { return word.replace(/(.)\1+/g, "$1"); }
const COLLAPSED = new Set(WORDS.map(collapse));

export function isProfanity(token: string): boolean {
  const word = normalizeToken(token);
  if (!word) return false;
  return LIST.has(word) || COLLAPSED.has(collapse(word));
}

/** "porra" → "p***", keeping surrounding punctuation ("Porra!" → "P***!"). Non-profane tokens are returned unchanged. */
export function maskToken(token: string): string {
  if (!isProfanity(token)) return token;
  const match = /^([^\p{L}\p{N}@$]*)([\s\S]*?)([^\p{L}\p{N}@$]*)$/u.exec(token);
  const lead = match?.[1] ?? "", core = match?.[2] ?? token, trail = match?.[3] ?? "";
  return `${lead}${core.slice(0, 1)}***${trail}`;
}

/** Masks every profane word in a caption text while keeping spacing; the transcript itself is never changed. */
export function maskText(text: string): string {
  return text.split(/(\s+)/).map((part) => /\s/.test(part) || !part ? part : maskToken(part)).join("");
}

export interface MuteInterval { start: number; end: number }

/** Exact source-time intervals of profane words that carry real per-word times, inside [from, to]. Imported cues without word times give none. */
export function profanityIntervals(cues: readonly TranscriptCue[], from: number, to: number): MuteInterval[] {
  const out: MuteInterval[] = [];
  for (const cue of cues) for (const word of cue.words ?? []) {
    if (word.end <= from || word.start >= to || word.end <= word.start || !isProfanity(word.text)) continue;
    out.push({ start: Math.max(from, word.start), end: Math.min(to, word.end) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** True when some profane word can only be masked visually because its cue has no per-word times (imported SRT/VTT). */
export function hasUntimedProfanity(cues: readonly TranscriptCue[], from: number, to: number): boolean {
  return cues.some((cue) => !cue.words?.length && cue.end > from && cue.start < to && cue.text.split(/\s+/).some(isProfanity));
}

/** Fade length around each muted word, so the cut never clicks. */
export const MUTE_FADE = 0.015;

/** Volume (0–1) at a source time: 0 for the whole word, short linear fades just outside it, 1 elsewhere. */
export function censorGain(intervals: readonly MuteInterval[], time: number, fade = MUTE_FADE): number {
  let gain = 1;
  for (const { start, end } of intervals) {
    if (time >= start && time <= end) return 0;
    if (time > start - fade && time < start) gain = Math.min(gain, (start - time) / fade);
    else if (time > end && time < end + fade) gain = Math.min(gain, (time - end) / fade);
  }
  return gain;
}
