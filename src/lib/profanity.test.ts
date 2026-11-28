import { describe, expect, it } from "vitest";
import { censorGain, hasUntimedProfanity, isProfanity, maskText, maskToken, profanityIntervals } from "./profanity";

describe("profanity censoring", () => {
  it("masks the complete offensive word as four asterisks", () => {
    expect(maskToken("porra")).toBe("****");
    expect(maskToken("caralho")).toBe("****");
    expect(maskToken("merda")).toBe("****");
  });
  it("ignores case, accents, punctuation and stretched letters", () => {
    expect(maskToken("Porra!")).toBe("****!");
    expect(isProfanity("DESGRAÇA")).toBe(true);
    expect(isProfanity("porraaaa")).toBe(true);
    expect(isProfanity("m3rda")).toBe(true);
  });
  it("does not censor ordinary words that only contain a swear word", () => {
    for (const word of ["computador", "cuidado", "disputa", "cara", "mer", "o que rola", "reputação", "acumular"]) expect(isProfanity(word)).toBe(false);
  });
  it("masks only the swear word inside a sentence", () => {
    expect(maskText("Ah não, porra, que merda!")).toBe("Ah não, ****, que ****!");
  });
  it("mutes the exact word interval from real word times, ignoring cues without them", () => {
    const cues = [
      { id: 1, start: 0, end: 2, text: "que porra é essa", words: [{ text: "que", start: 0, end: 0.3 }, { text: "porra", start: 0.4, end: 0.8 }, { text: "é", start: 0.9, end: 1 }, { text: "essa", start: 1.1, end: 1.5 }] },
      { id: 2, start: 3, end: 5, text: "caralho mano" },
    ];
    expect(profanityIntervals(cues, 0, 10)).toEqual([{ start: 0.4, end: 0.8 }]);
    expect(hasUntimedProfanity(cues, 0, 10)).toBe(true);
    const intervals = profanityIntervals(cues, 0, 10);
    expect(censorGain(intervals, 0.6)).toBe(0);
    expect(censorGain(intervals, 0.2)).toBe(1);
    expect(censorGain(intervals, 1.0)).toBe(1);
    expect(censorGain(intervals, 0.81)).toBeGreaterThan(0);
  });
});
