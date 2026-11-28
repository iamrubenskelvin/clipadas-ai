import { expect, it } from "vitest";
import { PREFERRED_CLIP_MIN, PREFERRED_CLIP_MAX, selectionSchema, selectionsToClips, type Selection } from "./analysis";
import type { TranscriptCue } from "./transcript";

const selection = (durationJustification: string | null): Selection => ({ startCueId: 1, endCueId: 3, title: "Pergunta, explicação e conclusão", reason: "A resposta explica o motivo e conclui o assunto.", relevance: 90, durationJustification });
function cues(duration: number): TranscriptCue[] {
  return [
    { id: 1, start: 12, end: 14, text: "Por que você mudou de ideia?" },
    { id: 2, start: 14, end: 12 + duration - 2, text: "Eu descobri uma informação importante que mudou minha decisão." },
    { id: 3, start: 12 + duration - 2, end: 12 + duration, text: "Por isso, decidi seguir outro caminho." },
  ];
}
const convert = (duration: number, justification: string | null) => selectionsToClips([selection(justification)], cues(duration), 220);

it("sets the preferred range to 30–60 seconds inclusive without requiring an exception", () => {
  expect([PREFERRED_CLIP_MIN, PREFERRED_CLIP_MAX]).toEqual([30, 60]);
  for (const duration of [30, 45, 60]) {
    expect(convert(duration, null)[0]).toMatchObject({ start: 12, end: 12 + duration });
  }
});
it("rejects cuts shorter than 30 seconds without a justification", () => {
  for (const duration of [5, 15, 29.99]) expect(() => convert(duration, null)).toThrow("precisam de justificativa");
});
it("allows a standalone short moment only with its explicit justification", () => {
  const justification = "A pergunta e a resposta encerram a decisão, sem referência a outro assunto.";
  expect(convert(15, justification)[0]).toMatchObject({ start: 12, end: 27 });
  expect(() => selectionSchema.parse({ selections: [selection("   ")] })).toThrow();
  const { durationJustification: _removed, ...missing } = selection(null);
  expect(() => selectionSchema.parse({ selections: [missing] })).toThrow();
});
it("requires a contextual justification for more than 60 seconds", () => {
  for (const duration of [60.01, 90, 180]) expect(() => convert(duration, null)).toThrow("precisam de justificativa");
});
it("permits longer complete explanations up to the existing maximum with justification", () => {
  for (const duration of [60.01, 90, 180]) {
    expect(convert(duration, "A explicação inclui a descoberta e sua consequência, necessárias para compreender a decisão.")[0]).toMatchObject({ start: 12, end: 12 + duration });
  }
});
it("never relaxes the editor's 5–180 second hard limits even for justified exceptions", () => {
  expect(() => convert(4.99, "Ideia independente.")).toThrow("pelo menos 5 segundos");
  expect(() => convert(180.01, "História completa.")).toThrow("Máximo de 3 minutos");
});
it("preserves the original question, development and conclusion without padding or changing cue boundaries", () => {
  const source = cues(45);
  const clip = selectionsToClips([selection(null)], source, 220)[0];
  expect(clip?.captions).toEqual(source);
  expect([clip?.start, clip?.end]).toEqual([12, 57]);
});