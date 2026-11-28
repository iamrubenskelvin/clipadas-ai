import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => {
  const upsert = vi.fn(async () => ({ error: null }));
  const update = vi.fn();
  const rpc = vi.fn(async () => ({ error: null }));
  const eq = vi.fn();
  let record: Record<string, unknown> | null = null;
  function query() {
    const chain = {
      select: vi.fn(() => chain), delete: vi.fn(() => chain), update: (values: unknown) => { update(values); return chain; },
      eq: (column: string, value: string) => { eq(column, value); return chain; },
      maybeSingle: async () => ({ data: record, error: null }),
      then: (resolve: (value: { error: null }) => unknown) => Promise.resolve({ error: null }).then(resolve),
    };
    return chain;
  }
  const client = { from: vi.fn(query) };
  return { client, eq, upsert, update, rpc, query, context: { userId: "owner-a", supabase: client }, setRecord: (value: Record<string, unknown> | null) => { record = value; } };
});
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  let validate: (value: unknown) => unknown = (value) => value;
  const chain = {
    middleware: () => chain,
    inputValidator: (fn: typeof validate) => { validate = fn; return chain; },
    handler: (fn: (args: { data: unknown; context: typeof fixture.context }) => unknown) => (options?: { data?: unknown }) => fn({ data: validate(options?.data), context: fixture.context }),
  };
  return chain;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: fixture.rpc, from: () => ({ ...fixture.query(), upsert: fixture.upsert }) } }));
vi.mock("./r2.server", () => ({ readR2Usage: vi.fn(async () => 123) }));
vi.mock("./r2-crypto.server", () => ({ encryptR2Secret: vi.fn(async () => "ciphertext"), decryptR2Secret: vi.fn(async () => "decrypted") }));
import { getR2Status, r2Manager } from "./r2.functions";
import { readR2Usage } from "./r2.server";

beforeEach(() => { vi.clearAllMocks(); fixture.setRecord(null); });
describe("R2 manager ownership and credential boundary", () => {
  it("persists the authenticated owner and returns no keys after real usage validation", async () => {
    const result = await r2Manager({ data: { action: "connect", account_id: "a".repeat(32), bucket_name: "videos", access_key_id: "access", secret_access_key: "secret" } });
    expect(readR2Usage).toHaveBeenCalledTimes(1);
    expect(fixture.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "owner-a", encrypted_secret_key: "ciphertext", used_bytes: 123 }), { onConflict: "user_id" });
    expect(result).toEqual({ connected: true, bucket_name: "videos", used_bytes: 123, limit_bytes: 9126805504, can_upload: true });
  });
  it("disconnect only targets the authenticated user's configuration", async () => {
    await expect(r2Manager({ data: { action: "disconnect" } })).resolves.toMatchObject({ connected: false, can_upload: false });
    expect(fixture.eq).toHaveBeenCalledWith("user_id", "owner-a");
    expect(fixture.update).toHaveBeenCalledWith(expect.objectContaining({ is_connected: false, access_key_id: "", encrypted_secret_key: "" }));
  });
  it("returns refreshed usage without returning stored credentials", async () => {
    fixture.setRecord({ account_id: "a".repeat(32), bucket_name: "videos", access_key_id: "access", encrypted_secret_key: "ciphertext", is_connected: true });
    const result = await r2Manager({ data: { action: "check_usage" } });
    expect(result).toEqual({ connected: true, bucket_name: "videos", used_bytes: 123, limit_bytes: 9126805504, can_upload: true });
    expect(fixture.eq).toHaveBeenCalledWith("user_id", "owner-a");
  });
  it("safe status projects only noncredential fields", async () => {
    fixture.setRecord({ bucket_name: "videos", used_bytes: 9126805504, is_connected: true, encrypted_secret_key: "must-not-leak" });
    await expect(getR2Status()).resolves.toEqual({ connected: true, bucket_name: "videos", used_bytes: 9126805504, limit_bytes: 9126805504, can_upload: false });
    expect(fixture.eq).toHaveBeenCalledWith("user_id", "owner-a");
  });
});