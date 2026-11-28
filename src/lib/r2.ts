import { z } from "zod";

export const R2_LIMIT_BYTES = 9126805504;
export const r2ConnectSchema = z.object({
  account_id: z.string().trim().regex(/^[a-f0-9]{32}$/i, "Account ID inválido."),
  bucket_name: z.string().trim().min(3).max(63).regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/, "Nome do bucket inválido."),
  access_key_id: z.string().trim().min(1).max(256),
  secret_access_key: z.string().min(1).max(1024),
});
export type R2ConnectInput = z.infer<typeof r2ConnectSchema>;
export interface R2Status { connected: boolean; bucket_name: string | null; used_bytes: number; limit_bytes: number; can_upload: boolean }
export const disconnectedR2: R2Status = { connected: false, bucket_name: null, used_bytes: 0, limit_bytes: R2_LIMIT_BYTES, can_upload: false };
export function r2CanUpload(connected: boolean, usedBytes: number) {
  return connected && Number.isSafeInteger(usedBytes) && usedBytes >= 0 && usedBytes < R2_LIMIT_BYTES;
}
export function r2UploadWarning(status: R2Status | undefined) {
  if (!status?.connected) return "Conecte seu Cloudflare R2 antes de enviar novos vídeos.";
  if (!r2CanUpload(status.connected, status.used_bytes)) return "Limite seguro de 8,5 GB atingido. Libere espaço no seu R2 e atualize o espaço antes de enviar.";
  return null;
}