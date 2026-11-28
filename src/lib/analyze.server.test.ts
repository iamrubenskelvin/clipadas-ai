import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ update: vi.fn(), upsert: vi.fn(), stream: vi.fn(), cues: Array.from({ length: 6 }, (_, i) => ({ id: i + 1, start: i * 10, end: (i + 1) * 10, text: `Fala ${i + 1}`, words: [{ text: "Fala", start: i * 10, end: i * 10 + 1 }] })) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  auth: { getUser: async () => ({ data: { user: { id: "owner" } }, error: null }) },
  from: () => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: {
      id: "00000000-0000-4000-8000-000000000000", duration: 60,
      cues: mocks.cues,
    }, error: null }) }) }),
    update: mocks.update,
  }),
}) }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }), upsert: mocks.upsert }),
} }));
vi.mock("./ai/responses.server", () => ({ createResponsesCall: mocks.stream }));
import { z } from "zod";
import { selectionSchema } from "./analysis";
import { ANALYSIS_PROMPT_VERSION, buildAnalysisInstructions, handleAnalysis } from "./analyze.server";

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it("rejects analysis without a signed-in caller", async () => {
  vi.stubEnv("SUPABASE_URL", "https://cloud.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-key");
  const response = await handleAnalysis(new Request("http://localhost/api/analyze", { method: "POST" }));
  expect(response.status).toBe(401);
  expect(mocks.stream).not.toHaveBeenCalled();
});

it("rejects a different origin even with a bearer header", async () => {
  vi.stubEnv("SUPABASE_URL", "https://cloud.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-key");
  const response = await handleAnalysis(new Request("http://localhost/api/analyze", { method: "POST", headers: { Origin: "https://other.example.test", Authorization: "Bearer test-token" } }));
  expect(response.status).toBe(403);
  expect(mocks.stream).not.toHaveBeenCalled();
});

it("returns a retryable 503 for provider HTTP 500 without overwriting saved clips or persisting an AI block", async () => {
  vi.stubEnv("SUPABASE_URL", "https://cloud.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubEnv("LOVABLE_API_KEY", "test-key");
  mocks.stream.mockReturnValue({ result: { fullStream: (async function* () {
    yield { type: "start" };
    yield { type: "error", error: { statusCode: 500, responseBody: '{"error":{"message":"Service Unavailable"}}' } };
  })() } });
  const response = await handleAnalysis(new Request("http://localhost/api/analyze", {
    method: "POST", headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
    body: JSON.stringify({ projectId: "00000000-0000-4000-8000-000000000000" }),
  }));
  expect(response.status).toBe(503);
  expect((await response.json()).message).toBeTruthy();
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.upsert).not.toHaveBeenCalled();
});

it("sends the entire transcript and persists and streams all six validated cuts with original word times", async () => {
  vi.stubEnv("SUPABASE_URL", "https://cloud.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubEnv("LOVABLE_API_KEY", "test-key");
  mocks.update.mockReturnValue({ eq: async () => ({ error: null }) });
  mocks.stream.mockReturnValue({ result: {
    fullStream: (async function* () { yield { type: "start" }; yield { type: "finish" }; })(),
    output: Promise.resolve({ selections: mocks.cues.map((cue) => ({ startCueId: cue.id, endCueId: cue.id, title: `Corte ${cue.id}`, reason: "Fala contextualizada", relevance: 85, durationJustification: "A fala conclui uma ideia independente neste intervalo." })) }),
  } });
  const response = await handleAnalysis(new Request("http://localhost/api/analyze", { method: "POST", headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" }, body: JSON.stringify({ projectId: "00000000-0000-4000-8000-000000000000" }) }));
  const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
  const result = events.find((event) => event.type === "result");
  expect(result?.clips).toHaveLength(6);
  expect(result?.clips[5]).toMatchObject({ start: 50, end: 60, relevance: 85, captions: [mocks.cues[5]] });
  expect(mocks.update.mock.calls[0]?.[0].clips).toHaveLength(6);
  const messages = mocks.stream.mock.calls[0]?.[2];
  const payload = JSON.parse(messages[0].content);
  expect(payload.transcript).toHaveLength(6);
  expect(payload.transcript[5]).toEqual({ id: 6, start: 50, end: 60, text: "Fala 6" });
  expect(payload.transcript[0]).not.toHaveProperty("words");
});

it("persists and streams multiple preferred 30-second cuts with their full source cues", async () => {
  vi.stubEnv("SUPABASE_URL", "https://cloud.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubEnv("LOVABLE_API_KEY", "test-key");
  mocks.update.mockReturnValue({ eq: async () => ({ error: null }) });
  mocks.stream.mockReturnValue({ result: {
    fullStream: (async function* () { yield { type: "start" }; yield { type: "finish" }; })(),
    output: Promise.resolve({ selections: [1, 4].map((startCueId) => ({ startCueId, endCueId: startCueId + 2, title: "Assunto completo", reason: "Pergunta, resposta e conclusão.", relevance: 90, durationJustification: null })) }),
  } });
  const response = await handleAnalysis(new Request("http://localhost/api/analyze", { method: "POST", headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" }, body: JSON.stringify({ projectId: "00000000-0000-4000-8000-000000000000" }) }));
  const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
  const result = events.find((event) => event.type === "result");
  expect(result?.clips.map((clip: { start: number; end: number }) => [clip.start, clip.end])).toEqual([[0, 30], [30, 60]]);
  expect(result?.clips[0].captions).toEqual(mocks.cues.slice(0, 3));
  expect(result?.clips[1].captions).toEqual(mocks.cues.slice(3));
  expect(mocks.update.mock.calls[0]?.[0].clips).toEqual(result?.clips);
});

it("does not persist or deliver an unjustified short AI selection", async () => {
  vi.stubEnv("SUPABASE_URL", "https://cloud.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubEnv("LOVABLE_API_KEY", "test-key");
  mocks.stream.mockReturnValue({ result: {
    fullStream: (async function* () { yield { type: "start" }; yield { type: "finish" }; })(),
    output: Promise.resolve({ selections: [{ startCueId: 1, endCueId: 1, title: "Frase isolada", reason: "Uma frase.", relevance: 85, durationJustification: null }] }),
  } });
  const response = await handleAnalysis(new Request("http://localhost/api/analyze", { method: "POST", headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" }, body: JSON.stringify({ projectId: "00000000-0000-4000-8000-000000000000" }) }));
  const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
  expect(events.some((event) => event.type === "error")).toBe(true);
  expect(events.some((event) => event.type === "result")).toBe(false);
  expect(mocks.update).not.toHaveBeenCalled();
});
it("sends the versioned 30–60 second instructions and a response format that requires durationJustification", async () => {
  vi.stubEnv("SUPABASE_URL", "https://cloud.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubEnv("LOVABLE_API_KEY", "test-key");
  mocks.stream.mockReturnValue({ result: { fullStream: (async function* () {
    yield { type: "error", error: { statusCode: 500, responseBody: "{}" } };
  })() } });
  await handleAnalysis(new Request("http://localhost/api/analyze", { method: "POST", headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" }, body: JSON.stringify({ projectId: "00000000-0000-4000-8000-000000000000" }) }));
  const sent = mocks.stream.mock.calls[0]?.[3] as string;
  expect(sent).toBe(buildAnalysisInstructions());
  expect(sent).toContain(`Versão das instruções: ${ANALYSIS_PROMPT_VERSION}.`);
  expect(sent).toContain("Priorize cortes de 30 a 60 segundos");
  expect(sent).toContain("Cortes acima de 60 segundos são permitidos");
  expect(sent).toContain("Cortes abaixo de 30 segundos");
  const schema = z.toJSONSchema(selectionSchema) as unknown as { properties: { selections: { items: { required: string[] } } } };
  expect(schema.properties.selections.items.required).toContain("durationJustification");
});
