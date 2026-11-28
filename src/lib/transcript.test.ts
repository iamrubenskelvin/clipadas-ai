import { describe, expect, it } from "vitest";
import { parseTranscript, subtitleTime } from "./transcript";
import { providerFailure, selectionsToClips } from "./analysis";
import { youtubeVideoId } from "./clipadas";

const srt = "1\n00:00:02,250 --> 00:00:05,000\nEsta é a fala verdadeira.\n\n2\n00:00:05,000 --> 00:00:09,750\nE esta é a conclusão.";
describe("real transcript and YouTube rules", () => {
  it("accepts an actual YouTube video ID", () => { expect(youtubeVideoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ"); expect(youtubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ"); });
  it("rejects invalid links, short IDs, lookalike domains and live channels", () => { for (const link of ["https://youtube.com/watch?v=abc", "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ", "https://youtube.com/@canal/live", "https://kick.com/canal", "javascript:alert(1)"]) expect(youtubeVideoId(link)).toBeNull(); });
  it("keeps SRT source timestamps and actual text", () => { expect(parseTranscript(srt, 12)).toEqual([{ id: 1, start: 2.25, end: 5, text: "Esta é a fala verdadeira." }, { id: 2, start: 5, end: 9.75, text: "E esta é a conclusão." }]); });
  it("reads VTT settings and subsecond timestamps", () => { expect(parseTranscript("WEBVTT\n\n00:02.250 --> 00:09.750 align:start\n<v Ana>Fala real</v>", 12)[0]).toMatchObject({ start: 2.25, end: 9.75, text: "Fala real" }); expect(subtitleTime("00:60:00.000")).toBeNull(); });
  it("rejects missing transcription instead of fabricating it", () => { expect(() => parseTranscript("WEBVTT", 12)).toThrow(); });
  it("rejects captions beyond the real video", () => { expect(() => parseTranscript(srt, 8)).toThrow(); });
  it("derives real cut times from source IDs, not AI invented seconds", () => { const clips = selectionsToClips([{ startCueId: 1, endCueId: 2, title: "Conclusão", reason: "Conclusão da fala citada", relevance: 80, durationJustification: "As duas falas contêm a afirmação e a conclusão completas." }], parseTranscript(srt, 12), 12); expect(clips[0]).toMatchObject({ start: 2.25, end: 9.75 }); });
  it("rejects invented evidence IDs", () => { expect(() => selectionsToClips([{ startCueId: 99, endCueId: 100, title: "Corte", reason: "Motivo", relevance: 80, durationJustification: null }], parseTranscript(srt, 12), 12)).toThrow(); });
  it("does not replace AI failure with fabricated clips", () => { expect(providerFailure(402, '{"message":"Créditos insuficientes"}')).toMatchObject({ status: 402, message: "Créditos insuficientes", persistentDenial: false }); expect(providerFailure(403, '{"error":{"type":"permission_error","message":"Acesso negado"}}').persistentDenial).toBe(true); });
  it("reports upstream HTTP 500 as temporary unavailability, not an app failure or permanent denial", () => {
    expect(providerFailure(500, '{"error":{"message":"Service Unavailable"}}')).toMatchObject({ status: 503, persistentDenial: false });
  });
  it("keeps gateway outages and timeouts retryable", () => {
    for (const status of [502, 503, 504]) expect(providerFailure(status, "upstream unavailable")).toMatchObject({ status: 503, persistentDenial: false });
  });
});