import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  handler: undefined as ((context: { request: Request }) => Promise<Response>) | undefined,
  process: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: { server: { handlers: { POST: (context: { request: Request }) => Promise<Response> } } }) => {
  fixture.handler = options.server.handlers.POST;
  return options;
} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("./processing-worker.server", () => ({ handleProcessingWorker: fixture.process }));
import "@/routes/api/public/processing-worker";

const token = "worker-test-token-with-at-least-32-characters";
const payload = {
  action: "multipart", job_id: "00000000-0000-4000-8000-000000000001",
  user_id: "00000000-0000-4000-8000-000000000002", lease_token: "00000000-0000-4000-8000-000000000003", revision: 4,
  operation: { action: "init_multipart", fileName: "youtube-source.mp4", fileSize: 10485763, contentType: "video/mp4", requestId: "00000000-0000-4000-8000-000000000001" },
};
async function callback(authorization: string) {
  if (!fixture.handler) throw new Error("Worker callback handler was not registered");
  return fixture.handler({ request: new Request("https://app.example/api/public/processing-worker", { method: "POST", headers: { Authorization: authorization, "Content-Type": "application/json" }, body: JSON.stringify(payload) }) });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("WORKER_AUTH_TOKEN", token);
  vi.stubEnv("R2_ENCRYPTION_KEY", "encryption-test-value-with-at-least-32-characters");
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("authenticated worker multipart callback", () => {
  it("passes the source requestId without projectId to the handler", async () => {
    fixture.process.mockResolvedValueOnce(Response.json({ key: "temp/owner/job/youtube-source.mp4", uploadId: "upload" }));
    const response = await callback(`Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(fixture.process).toHaveBeenCalledWith(payload, {}, "encryption-test-value-with-at-least-32-characters");
    expect(await response.json()).toMatchObject({ uploadId: "upload" });
  });
  it("logs the real causal error only on the server and keeps the HTTP response safe", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fixture.process.mockRejectedValueOnce(new Error("R2 reservation failed", { cause: { message: "duplicate key value", code: "23505" } }));
    const response = await callback(`Bearer ${token}`);
    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalledWith("[processing-worker] Callback failed", expect.objectContaining({ job_id: payload.job_id, action: "multipart", operation: "init_multipart", error: expect.objectContaining({ message: "R2 reservation failed", cause: { message: "duplicate key value", code: "23505" } }) }));
    const body = JSON.stringify(await response.json());
    expect(body).not.toContain("duplicate key");
    expect(body).not.toContain(token);
  });
  it("refuses an unauthenticated caller before processing or logging private work", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await callback("Bearer incorrect-token");
    expect(response.status).toBe(401);
    expect(fixture.process).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});