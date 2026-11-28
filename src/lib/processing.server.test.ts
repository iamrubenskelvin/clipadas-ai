import { describe, expect, it, vi, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { dispatchProcessingJob } from "./processing.server";

afterEach(() => vi.unstubAllGlobals());
function fake(job: Record<string, unknown> | null) {
  const filters: [string,unknown][] = [], updates: Record<string,unknown>[] = [];
  const chain = { select: () => chain, eq: (field: string, value: unknown) => { filters.push([field,value]); return chain; }, is: (field: string, value: unknown) => { filters.push([field,value]); return chain; }, update: (value: Record<string,unknown>) => { updates.push(value); return chain; }, maybeSingle: async () => ({ data: job, error: null }), then: (resolve: (x: unknown) => unknown) => Promise.resolve({ data: job, error: null }).then(resolve) };
  return { client: { from: () => chain } as unknown as SupabaseClient<Database>, filters, updates };
}
describe("worker dispatch", () => {
  it("leaves an undispatched job queued when no worker is configured", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const fixture = fake({ id: "job", status: "queued", dispatched_at: null, pause_reason: null });
    const result = await dispatchProcessingJob(fixture.client,"job","owner",undefined,undefined);
    expect(result.dispatched).toBe(false); expect(fetcher).not.toHaveBeenCalled();
    expect(fixture.updates[0]?.["status"]).toBeUndefined();
    expect(fixture.filters).toContainEqual(["user_id","owner"]);
  });
  it("sends only job and owner identities to the configured private worker", async () => {
    const fetcher = vi.fn(async (_url: URL, _options: RequestInit) => ({ ok: true })); vi.stubGlobal("fetch", fetcher);
    const fixture = fake({ id: "job", status: "queued", dispatched_at: null, pause_reason: null });
    const result = await dispatchProcessingJob(fixture.client,"job","owner","https://example.test/worker","a".repeat(64));
    expect(result.dispatched).toBe(true);
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ body: JSON.stringify({ job_id: "job",user_id:"owner" }), redirect: "error" });
    expect(result).not.toHaveProperty("url");
  });
  it("rejects unknown owners before contacting a worker", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher); const fixture = fake(null);
    await expect(dispatchProcessingJob(fixture.client,"job","owner","https://example.test/worker","a".repeat(64))).rejects.toThrow(/conta/);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("does not resend dispatched or paused jobs", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const fixture = fake({ status:"queued",dispatched_at:"2026-11-28",pause_reason:null });
    expect((await dispatchProcessingJob(fixture.client,"job","owner","https://example.test/worker","a".repeat(64))).dispatched).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
});