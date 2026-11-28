import { describe, expect, it } from "vitest";
import { activeCaption, CAPTION_COLORS, MARQVI_STYLE, normalizeCaptionStyle, WORD_HOLD_SECONDS } from "./caption-style";
import { editCueText, type TranscriptCue } from "./transcript";
import { wordsToCues } from "./asr/cues";

const cue: TranscriptCue = { id: 1, start: 1, end: 3, text: "Ai meu Deus, vira minha roupa!", words: [
  { text: "Ai", start: 1.0, end: 1.2 }, { text: "meu", start: 1.2, end: 1.4 }, { text: "Deus,", start: 1.4, end: 1.9 },
  { text: "vira", start: 2.1, end: 2.3 }, { text: "minha", start: 2.3, end: 2.6 }, { text: "roupa!", start: 2.6, end: 3.0 },
] };

describe("MARQVI caption style", () => {
  it("defaults to yellow, uppercase, bold, black outline and shadow", () => {
    expect(MARQVI_STYLE.color).toBe("#FFD400");
    expect(MARQVI_STYLE.uppercase).toBe(true);
    expect(MARQVI_STYLE.bold).toBe(true);
    expect(MARQVI_STYLE.stroke).toBeGreaterThan(0);
    expect(MARQVI_STYLE.shadowOpacity).toBeGreaterThan(0);
    expect(MARQVI_STYLE.align).toBe("center");
  });
  it("offers yellow, white, red, orange and blue", () => {
    expect(CAPTION_COLORS.map((c) => c.name)).toEqual(["Amarelo", "Branco", "Vermelho", "Laranja", "Azul"]);
  });
  it("falls back to MARQVI for missing or broken saved settings and keeps values in range", () => {
    expect(normalizeCaptionStyle(undefined)).toEqual(MARQVI_STYLE);
    const s = normalizeCaptionStyle({ color: "not-a-color", size: 9999, y: -5, font: "Comic" });
    expect(s.color).toBe("#FFD400"); expect(s.size).toBe(140); expect(s.y).toBe(10); expect(s.font).toBe("Montserrat");
  });
});

describe("one word at a time", () => {
  it("shows exactly one word, the one being spoken", () => {
    expect(activeCaption([cue], 1.05)).toMatchObject({ text: "Ai", mode: "word" });
    expect(activeCaption([cue], 1.25)?.text).toBe("meu");
    expect(activeCaption([cue], 2.0)?.text).toBe("Deus,");
    expect(activeCaption([cue], 2.15)?.text).toBe("vira");
    expect(activeCaption([cue], 2.9)?.text).toBe("roupa!");
  });
  it("shows nothing before the first word and clears after the hold", () => {
    expect(activeCaption([cue], 0.9)).toBeNull();
    expect(activeCaption([cue], 3.0 + WORD_HOLD_SECONDS + 0.01)).toBeNull();
  });
  it("shows the whole phrase for cues without real word times instead of estimating", () => {
    const srt: TranscriptCue = { id: 2, start: 5, end: 7, text: "Legenda importada" };
    expect(activeCaption([srt], 6)).toMatchObject({ text: "Legenda importada", mode: "phrase" });
  });
});

describe("editing keeps only real word times", () => {
  it("keeps times when the word count is unchanged", () => {
    const edited = editCueText(cue, "Ai meu Deus, vira minha ROUPA!");
    expect(edited.words?.[5]).toEqual({ text: "ROUPA!", start: 2.6, end: 3.0 });
  });
  it("drops word times when the count changes, so no time is invented", () => {
    expect(editCueText(cue, "Ai meu Deus").words).toBeUndefined();
  });
});

describe("word-level transcript grouping", () => {
  it("keeps Whisper word times, offset by window, and breaks cues at sentence ends", () => {
    const cues = wordsToCues([{ offset: 30, windowEnd: 60, chunks: [
      { text: " Ai", timestamp: [1, 1.2] }, { text: " meu", timestamp: [1.2, 1.4] }, { text: " Deus!", timestamp: [1.4, 1.9] },
      { text: " Vira", timestamp: [2.1, 2.3] }, { text: " [Música]", timestamp: [2.3, 2.5] },
    ] }], 120);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({ id: 1, start: 31, end: 31.9, text: "Ai meu Deus!" });
    expect(cues[0]?.words?.[1]).toEqual({ text: "meu", start: 31.2, end: 31.4 });
    expect(cues[1]).toMatchObject({ id: 2, start: 32.1, end: 32.3, text: "Vira" });
  });
});
