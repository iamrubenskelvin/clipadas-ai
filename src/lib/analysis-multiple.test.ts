import { expect, it } from "vitest";
import { selectionSchema, selectionsToClips, type Selection } from "./analysis";
import type { TranscriptCue } from "./transcript";

const cues: TranscriptCue[] = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, start: i * 10, end: i * 10 + 10, text: `Fala de teste ${i + 1}.`, words: [{ text: "Fala", start: i * 10, end: i * 10 + 1 }] }));
const selection = (startCueId: number, endCueId = startCueId, relevance = 80): Selection => ({ startCueId, endCueId, title: "Trecho", reason: "Fala contextualizada", relevance, durationJustification: "A fala contém pergunta e resposta completas, sem depender das demais." });

it("accepts and preserves 30 independent cuts including the last cue, without a count cap", () => {
  const selections = cues.map((cue) => selection(cue.id));
  expect(selectionSchema.parse({ selections }).selections).toHaveLength(30);
  const clips = selectionsToClips(selections, cues, 300);
  expect(clips).toHaveLength(30);
  expect(clips[29]).toMatchObject({ start: 290, end: 300, relevance: 80 });
  expect(clips[29]?.captions).toEqual([cues[29]]);
});
it("keeps the stronger duplicate instead of failing the entire analysis", () => {
  const clips = selectionsToClips([selection(1, 2, 60), selection(1, 2, 95)], cues, 300);
  expect(clips).toHaveLength(1);
  expect(clips[0]?.relevance).toBe(95);
});
it("suppresses excessive overlap but preserves distinct slightly overlapping moments", () => {
  const clips = selectionsToClips([selection(1, 5, 90), selection(2, 5, 80), selection(5, 8, 85)], cues, 300);
  expect(clips.map((clip) => [clip.start, clip.end])).toEqual([[0, 50], [40, 80]]);
});
it("continues enforcing the existing editor's 5–180 second duration bounds", () => {
  expect(() => selectionsToClips([selection(1, 19)], cues, 300)).toThrow("Máximo de 3 minutos");
  expect(() => selectionsToClips([selection(1)], [{ id: 1, start: 0, end: 4, text: "Curto" }], 10)).toThrow("pelo menos 5 segundos");
});
it("requires an actual AI relevance score between 0 and 100", () => {
  for (const relevance of [-1, 101, 1.5]) expect(() => selectionSchema.parse({ selections: [selection(1, 1, relevance)] })).toThrow();
});
it("does not pad an empty result with fabricated cuts", () => {
  expect(selectionsToClips([], cues, 300)).toEqual([]);
});