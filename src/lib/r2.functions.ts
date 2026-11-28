import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { decryptR2Secret, encryptR2Secret } from "./r2-crypto.server";
import { readR2Usage } from "./r2.server";
import { disconnectedR2, R2_LIMIT_BYTES, r2CanUpload, r2ConnectSchema, type R2Status } from "./r2";

const key = () => process.env["R2_ENCRYPTION_KEY"] ?? "";
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connect") }).merge(r2ConnectSchema),
  z.object({ action: z.literal("check_usage") }),
  z.object({ action: z.literal("disconnect") }),
]);
export type R2Action = z.infer<typeof actionSchema>;

export const getR2Status = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<R2Status> => {
  const { data, error } = await context.supabase.from("user_r2_configs").select("bucket_name, used_bytes, is_connected").eq("user_id", context.userId).maybeSingle();
  if (error) throw new Error("Não foi possível consultar o armazenamento R2.");
  if (!data?.is_connected) return disconnectedR2;
  return { connected: true, bucket_name: data.bucket_name, used_bytes: data.used_bytes, limit_bytes: R2_LIMIT_BYTES, can_upload: r2CanUpload(true, data.used_bytes) };
});

export const r2Manager = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data: R2Action) => actionSchema.parse(data)).handler(async ({ data, context }): Promise<R2Status> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const userId = context.userId;
  if (data.action === "disconnect") {
    // Preserve registry identity for reconnection; scrub credentials rather than cascading away media references.
    const { error } = await supabaseAdmin.from("user_r2_configs").update({ is_connected: false, access_key_id: "", encrypted_secret_key: "", updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) throw new Error("Não foi possível desconectar o R2.");
    return disconnectedR2;
  }
  if (data.action === "connect") {
    const { action: _action, ...config } = data;
    const previous = await supabaseAdmin.from("user_r2_configs").select("id, account_id, bucket_name").eq("user_id", userId).maybeSingle();
    if (previous.error) throw new Error("Não foi possível verificar a conexão anterior.");
    if (previous.data && (previous.data.account_id !== config.account_id || previous.data.bucket_name !== config.bucket_name)) {
      const uploads = await supabaseAdmin.from("r2_uploads").select("id").eq("user_id", userId).in("status", ["reserved", "uploading", "complete"]).limit(1);
      if (uploads.error || uploads.data?.length) throw new Error("Reconecte o mesmo bucket R2: há vídeos ou envios vinculados ao bucket anterior.");
    }
    const used = await readR2Usage(config);
    const encrypted = await encryptR2Secret(config.secret_access_key, key(), userId);
    const { error } = await supabaseAdmin.from("user_r2_configs").upsert({ user_id: userId, account_id: config.account_id, bucket_name: config.bucket_name, access_key_id: config.access_key_id, encrypted_secret_key: encrypted, used_bytes: used, is_connected: true, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) throw new Error("O R2 foi validado, mas não foi possível salvar a conexão.");
    return { connected: true, bucket_name: config.bucket_name, used_bytes: used, limit_bytes: R2_LIMIT_BYTES, can_upload: r2CanUpload(true, used) };
  }
  const { data: saved, error } = await supabaseAdmin.from("user_r2_configs").select("account_id, bucket_name, access_key_id, encrypted_secret_key, is_connected, updated_at").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Não foi possível consultar o armazenamento R2.");
  if (!saved?.is_connected) return disconnectedR2;
  const used = await readR2Usage({ account_id: saved.account_id, bucket_name: saved.bucket_name, access_key_id: saved.access_key_id, secret_access_key: await decryptR2Secret(saved.encrypted_secret_key, key(), userId) });
  const update = await supabaseAdmin.rpc("reconcile_r2_usage", { p_owner: userId, p_observed: used, p_before: saved.updated_at });
  if (update.error) throw new Error("Não foi possível salvar o espaço atualizado.");
  const refreshed = await context.supabase.from("user_r2_configs").select("used_bytes").eq("user_id", userId).maybeSingle();
  if (refreshed.error) throw new Error("Não foi possível verificar o espaço atualizado.");
  const currentUsed = refreshed.data?.used_bytes ?? used;
  return { connected: true, bucket_name: saved.bucket_name, used_bytes: currentUsed, limit_bytes: R2_LIMIT_BYTES, can_upload: r2CanUpload(true, currentUsed) };
});