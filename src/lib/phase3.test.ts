import { describe, expect, it } from "vitest";
import { distributeAfterLive } from "./editorial-calendar";
import { enqueueSchema, MAX_LIVE_SECONDS, jobCanRetry, progressIsForward } from "./processing";
import { verifyWorkerToken, workerSchema } from "./processing-worker";
import { selectionsToClips } from "./analysis";
import type { Clip } from "./clipadas";

const clip = (id: string, start = 0): Clip => ({ id, start, end: start + 45, title: "Momento", caption: "", hashtags: "", subtitle: [], reason: "Completo", captions: [], socials: ["tiktok"], slot: null, status: "pending", watermark: 70, thumb: 0, kind: "serio", censor: false });
const identity = { job_id: "00000000-0000-4000-8000-000000000001", user_id: "00000000-0000-4000-8000-000000000002" };

describe("Phase 3 rules", () => {
  it("keeps new generated clips explicitly uncensored", () => {
    const clips = selectionsToClips([{ startCueId: 1, endCueId: 1, title: "Momento", reason: "Completo", relevance: 90, durationJustification: null }], [{ id: 1, start: 0, end: 45, text: "porra" }], 60);
    expect(clips[0]?.censor).toBe(false);
  });
  it("accepts lives from 2h through exactly 15h and rejects larger inputs", () => {
    expect(MAX_LIVE_SECONDS).toBe(54000);
    const base = { source_type: "youtube_url", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", channel: "canal", authorized: true, request_id: identity.job_id };
    expect(enqueueSchema.safeParse({ ...base, duration_seconds: 7200 }).success).toBe(true);
    expect(enqueueSchema.safeParse({ ...base, duration_seconds: 54000 }).success).toBe(true);
    expect(enqueueSchema.safeParse({ ...base, duration_seconds: 54001 }).success).toBe(false);
  });
  it("requires explicit authorization and valid YouTube hosts", () => {
    const base = { source_type: "youtube_url", channel: "canal", authorized: true, request_id: identity.job_id, duration_seconds: 7200 };
    expect(enqueueSchema.safeParse({ ...base, url: "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ" }).success).toBe(false);
    expect(enqueueSchema.safeParse({ ...base, url: "https://youtu.be/dQw4w9WgXcQ", authorized: false }).success).toBe(false);
  });
  it("allows explicit failed-job retry but never automatically bypasses a provider block", () => {
    expect(jobCanRetry({ status: "failed", pause_reason: null })).toBe(true);
    expect(jobCanRetry({ status: "failed", pause_reason: "provider_access" })).toBe(false);
    expect(jobCanRetry({ status: "completed", pause_reason: null })).toBe(false);
  });
  it("rejects regressions in progress and block completion", () => {
    const job = { progress_percent: 42, completed_chunks: 4, status: "transcribing" };
    expect(progressIsForward(job, { progress_percent: 43, completed_chunks: 5, status: "transcribing" })).toBe(true);
    expect(progressIsForward(job, { progress_percent: 41, completed_chunks: 5, status: "transcribing" })).toBe(false);
    expect(progressIsForward(job, { progress_percent: 43, completed_chunks: 3, status: "transcribing" })).toBe(false);
    expect(progressIsForward(job, { progress_percent: 43, completed_chunks: 5, status: "chunking" })).toBe(false);
  });
  it("schedules chronological cuts at spaced times on the civil day following the live", () => {
    const live = new Date(2026, 10, 28, 23, 45);
    const scheduled = distributeAfterLive([clip("b", 90), clip("a", 0), clip("c", 180)], live);
    const a = scheduled.find((c) => c.id === "a"), b = scheduled.find((c) => c.id === "b");
    expect(a?.slot && new Date(a.slot).getDate()).toBe(29);
    expect(a?.slot && new Date(a.slot).getHours()).toBe(9);
    expect(b?.slot && new Date(b.slot).getHours()).toBe(13);
    expect(scheduled.map((c) => c.status)).toEqual(["scheduled", "scheduled", "scheduled"]);
    expect(scheduled.every((c) => c.socials.includes("tiktok"))).toBe(true);
  });
  it("keeps scheduled and published cuts intact when distributing pending cuts", () => {
    const published = { ...clip("posted"), status: "published" as const, slot: new Date(2026, 10, 29, 9).toISOString() };
    const scheduled = distributeAfterLive([published, clip("a")], new Date(2026, 10, 28));
    expect(scheduled[0]).toEqual(published);
    expect(scheduled[1]?.slot).not.toBe(published.slot);
  });
  it("handles month and year rollover without changing the next-day rule", () => {
    const next = distributeAfterLive([clip("a")], new Date(2026, 11, 31, 23));
    expect(next[0]?.slot && new Date(next[0].slot).getFullYear()).toBe(2027);
    expect(next[0]?.slot && new Date(next[0].slot).getMonth()).toBe(0);
    expect(next[0]?.slot && new Date(next[0].slot).getDate()).toBe(1);
  });
  it("requires worker authentication and rejects missing or incorrect shared tokens", async () => {
    expect(await verifyWorkerToken("a".repeat(64), "a".repeat(64))).toBe(true);
    expect(await verifyWorkerToken("b".repeat(64), "a".repeat(64))).toBe(false);
    expect(await verifyWorkerToken("", "a".repeat(64))).toBe(false);
  });
  it("requires job, owner, lease and revision on worker writes", () => {
    expect(workerSchema.safeParse({ action: "complete", ...identity }).success).toBe(false);
    expect(workerSchema.safeParse({ action: "complete", ...identity, lease_token: identity.job_id, revision: 2 }).success).toBe(true);
  });
});