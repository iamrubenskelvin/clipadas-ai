import { describe, expect, it } from "vitest";
import { chunksToCues } from "./cues";

describe("chunksToCues", () => {
  it("offsets segments by their window start", () => {
    const cues = chunksToCues([{ offset: 30, windowEnd: 60, chunks: [{ text: " Olá ", timestamp: [2, 5] }] }], 60);
    expect(cues).toEqual([{ id: 1, start: 32, end: 35, text: "Olá" }]);
  });
  it("closes an open last segment at the window end and never past the video", () => {
    const cues = chunksToCues([{ offset: 0, windowEnd: 20, chunks: [{ text: "fim", timestamp: [18, null] }] }], 19.5);
    expect(cues[0]?.end).toBe(19.5);
  });
  it("drops empty and blank-audio segments", () => {
    expect(chunksToCues([{ offset: 0, windowEnd: 30, chunks: [{ text: " ", timestamp: [0, 1] }, { text: "[BLANK_AUDIO]", timestamp: [1, 2] }] }], 30)).toEqual([]);
  });
});
