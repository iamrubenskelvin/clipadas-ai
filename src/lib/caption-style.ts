import { maskText } from "./profanity";
import type { CueWord, TranscriptCue } from "./transcript";

/** Caption look; sizes are pixels on the 720 × 1280 export frame, positions are percentages of that frame. */
export interface CaptionStyle {
  preset: string;
  font: CaptionFont;
  size: number;
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
  color: string;
  stroke: number;
  background: boolean;
  shadowOpacity: number;
  shadowBlur: number;
  shadowDistance: number;
  shadowAngle: number;
  x: number;
  y: number;
  scale: number;
  align: "left" | "center" | "right";
}

export const CAPTION_FONTS = [
  { id: "Montserrat", label: "Montserrat", bold: 900, regular: 600 },
  { id: "Anton", label: "Anton", bold: 700, regular: 400 },
  { id: "Bebas Neue", label: "Bebas Neue", bold: 700, regular: 400 },
  { id: "Bangers", label: "Bangers", bold: 700, regular: 400 },
  { id: "Chakra Petch", label: "Chakra Petch", bold: 700, regular: 500 },
] as const;
export type CaptionFont = (typeof CAPTION_FONTS)[number]["id"];

export const CAPTION_COLORS = [
  { name: "Amarelo", value: "#FFD400" },
  { name: "Branco", value: "#FFFFFF" },
  { name: "Vermelho", value: "#FF2B2B" },
  { name: "Laranja", value: "#FF8A00" },
  { name: "Azul", value: "#2F9BFF" },
] as const;

export const LIMITS = {
  size: [32, 140], stroke: [0, 20], shadowOpacity: [0, 100], shadowBlur: [0, 30], shadowDistance: [0, 30],
  shadowAngle: [0, 360], x: [10, 90], y: [10, 90], scale: [50, 200],
} as const satisfies Record<string, readonly [number, number]>;

/** MARQVI: big bold yellow caps, strong black outline and a soft black drop shadow, lower-center. */
export const MARQVI_STYLE: CaptionStyle = {
  preset: "marqvi", font: "Montserrat", size: 84, bold: true, italic: false, uppercase: true, color: "#FFD400", stroke: 9,
  background: false, shadowOpacity: 75, shadowBlur: 6, shadowDistance: 7, shadowAngle: 90, x: 50, y: 74, scale: 100, align: "center",
};

export const CAPTION_PRESETS: { id: string; label: string; style: CaptionStyle }[] = [
  { id: "marqvi", label: "MARQVI", style: MARQVI_STYLE },
  { id: "branco", label: "Branco clássico", style: { ...MARQVI_STYLE, preset: "branco", color: "#FFFFFF", stroke: 7, shadowOpacity: 55 } },
  { id: "impacto", label: "Impacto", style: { ...MARQVI_STYLE, preset: "impacto", font: "Anton", size: 96, color: "#FFFFFF", stroke: 10, shadowOpacity: 85, shadowDistance: 9 } },
  { id: "tarja", label: "Tarja", style: { ...MARQVI_STYLE, preset: "tarja", font: "Montserrat", size: 70, color: "#FFFFFF", stroke: 0, background: true, shadowOpacity: 0 } },
];

const clamp = (value: unknown, [min, max]: readonly [number, number], fallback: number) => {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
};

/** Accepts stored/unknown data and always returns a complete, in-range style (MARQVI for anything missing). */
export function normalizeCaptionStyle(raw: unknown, base: CaptionStyle = MARQVI_STYLE): CaptionStyle {
  const v = raw && typeof raw === "object" ? raw as Partial<Record<keyof CaptionStyle, unknown>> : {};
  const font = CAPTION_FONTS.find((f) => f.id === v.font)?.id ?? base.font;
  const color = typeof v.color === "string" && /^#[0-9a-f]{6}$/i.test(v.color) ? v.color.toUpperCase() : base.color;
  const bool = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback;
  return {
    preset: typeof v.preset === "string" ? v.preset : base.preset, font, color,
    size: clamp(v.size, LIMITS.size, base.size), stroke: clamp(v.stroke, LIMITS.stroke, base.stroke),
    bold: bool(v.bold, base.bold), italic: bool(v.italic, base.italic), uppercase: bool(v.uppercase, base.uppercase), background: bool(v.background, base.background),
    shadowOpacity: clamp(v.shadowOpacity, LIMITS.shadowOpacity, base.shadowOpacity), shadowBlur: clamp(v.shadowBlur, LIMITS.shadowBlur, base.shadowBlur),
    shadowDistance: clamp(v.shadowDistance, LIMITS.shadowDistance, base.shadowDistance), shadowAngle: clamp(v.shadowAngle, LIMITS.shadowAngle, base.shadowAngle),
    x: clamp(v.x, LIMITS.x, base.x), y: clamp(v.y, LIMITS.y, base.y), scale: clamp(v.scale, LIMITS.scale, base.scale),
    align: v.align === "left" || v.align === "right" || v.align === "center" ? v.align : base.align,
  };
}

/** A word stays on screen until the next word starts, but never more than this after its own real end. */
export const WORD_HOLD_SECONDS = 0.5;

export interface ActiveCaption { text: string; mode: "word" | "phrase"; since: number }

/**
 * What to show at a source time. Cues with real word times show ONE word at a time; cues without them
 * (imported SRT/VTT or edited to a different word count) show the whole phrase, never estimated word times.
 */
/** Caption on screen at `time`; with `censor`, swear words are masked for display only (timing and transcript unchanged). */
export function activeCaption(cues: readonly TranscriptCue[], time: number, censor = false): ActiveCaption | null {
  const caption = rawActiveCaption(cues, time);
  return caption && censor ? { ...caption, text: maskText(caption.text) } : caption;
}

function rawActiveCaption(cues: readonly TranscriptCue[], time: number): ActiveCaption | null {
  for (const cue of cues) {
    if (cue.words?.length) {
      const words: CueWord[] = cue.words;
      for (let i = words.length - 1; i >= 0; i--) {
        const word = words[i];
        if (!word || word.start > time) continue;
        const next = words[i + 1]?.start ?? cues[cues.indexOf(cue) + 1]?.start ?? Infinity;
        if (time < Math.min(next, Math.max(word.end, word.start) + WORD_HOLD_SECONDS)) return { text: word.text, mode: "word", since: time - word.start };
        break;
      }
    } else if (time >= cue.start && time < cue.end) return { text: cue.text, mode: "phrase", since: time - cue.start };
  }
  return null;
}

/** The parts of a caption style that make up its position and size on the frame. */
export const CAPTION_POSITION_KEYS = ["x", "y", "size", "scale", "align"] as const;
/** Copies only the position and size from `source` onto `target`, keeping its colors, font and effects. */
export function withCaptionPosition(target: CaptionStyle, source: CaptionStyle): CaptionStyle {
  const next = { ...target };
  for (const key of CAPTION_POSITION_KEYS) (next as Record<string, unknown>)[key] = source[key];
  return normalizeCaptionStyle(next, target);
}
