import { z } from "zod";
import { R2_LIMIT_BYTES } from "./r2";

export const R2_PART_BYTES = 10 * 1024 * 1024;
export const R2_PART_URL_SECONDS = 3600;
export const R2_READ_URL_SECONDS = 7200;
export const partSchema = z.object({ PartNumber: z.number().int().min(1).max(10000), ETag: z.string().min(1).max(256) });
const keySchema = z.string().min(1).max(1024);
const uploadIdentity = { key: keySchema, uploadId: z.string().min(1).max(2048) };
const cueSchema = z.object({ id: z.number(), start: z.number().nonnegative(), end: z.number().positive(), text: z.string(), words: z.array(z.object({ text: z.string(), start: z.number(), end: z.number() })).optional() });
export const multipartSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("init_multipart"), fileName: z.string().min(1).max(255), fileSize: z.number().int().positive().max(R2_LIMIT_BYTES), contentType: z.string().regex(/^video\/[a-z0-9.+-]+$/i), requestId: z.string().uuid().optional(), projectId: z.string().uuid().optional(), clipId: z.string().min(1).max(256).optional() }),
  z.object({ action: z.literal("sign_part"), ...uploadIdentity, partNumber: z.number().int().min(1).max(10000) }),
  z.object({ action: z.literal("complete_multipart"), ...uploadIdentity, parts: z.array(partSchema).min(1).max(10000) }),
  z.object({ action: z.literal("abort_multipart"), ...uploadIdentity }),
  z.object({ action: z.literal("get_signed_url"), key: keySchema }),
  z.object({ action: z.literal("delete_object"), key: keySchema, originalProjectId: z.string().uuid().optional(), confirmed: z.literal(true).optional() }),
  z.object({ action: z.literal("resume_multipart"), ...uploadIdentity }),
  z.object({ action: z.literal("register_source"), key: keySchema, duration: z.number().finite().min(5).max(54000), channel: z.string().trim().min(1).max(256), cues: z.array(cueSchema) }),
  z.object({ action: z.literal("cleanup_project"), projectId: z.string().uuid() }),
]);
export type MultipartAction = z.infer<typeof multipartSchema>;
export type CompletedPart = z.infer<typeof partSchema>;
export interface MultipartResult { key?: string; uploadId?: string; url?: string; parts?: CompletedPart[]; complete?: boolean; projectId?: string; cleaned?: boolean; cleanupPending?: boolean }
export type MultipartCall = (options: { data: MultipartAction }) => Promise<MultipartResult>;
export interface PendingR2Upload { owner: string; uploadId: string; key: string; fileName: string; fileSize: number; contentType: string; completedParts: CompletedPart[]; complete: boolean; requestId?: string | undefined }
export const pendingSchema = z.object({ owner: z.string(), ...uploadIdentity, fileName: z.string(), fileSize: z.number().int().positive(), contentType: z.string(), completedParts: z.array(partSchema), complete: z.boolean(), requestId: z.string().uuid().optional() });
export const r2SafeFileName = (name: string) => name.replace(/[\\/\u0000-\u001f]/g, "_").replace(/^\.+/, "_");
export const pendingUploadKey = (owner: string) => `clipadas:r2-upload:v2:${owner}`;
export function readPendingUpload(owner: string): PendingR2Upload | null {
  try { const raw = localStorage.getItem(pendingUploadKey(owner)); if (!raw) return null; const parsed = pendingSchema.safeParse(JSON.parse(raw)); return parsed.success && parsed.data.owner === owner ? parsed.data : null; } catch { return null; }
}
export function assertSameUpload(file: Pick<File, "name" | "size">, pending: PendingR2Upload) {
  if (file.name !== pending.fileName || file.size !== pending.fileSize) throw new Error("Selecione o mesmo arquivo: nome e tamanho precisam corresponder ao envio interrompido.");
}
export function r2FitsQuota(used: number, size: number, reserved = 0) {
  return [used, size, reserved].every((value) => Number.isSafeInteger(value) && value >= 0) && size > 0 && used + reserved + size <= R2_LIMIT_BYTES;
}
export function assertOwnerKey(key: string, owner: string) {
  const segments = key.split("/");
  if (!(["temp", "clips"].includes(segments[0] ?? "")) || segments[1] !== owner || segments.length < 4 || segments.some((segment) => !segment || segment === "." || segment === ".." || /[\\\u0000-\u001f]/.test(segment))) throw new Error("Arquivo R2 não pertence à sua conta.");
}
export function validateUploadedParts(parts: { PartNumber?: number | undefined; ETag?: string | undefined; Size?: number | undefined }[], fileSize: number): CompletedPart[] {
  const count = Math.ceil(fileSize / R2_PART_BYTES);
  if (parts.length !== count) throw new Error("Envio incompleto. Retome as partes restantes.");
  return parts.map((part, index) => {
    const expected = Math.min(R2_PART_BYTES, fileSize - index * R2_PART_BYTES);
    if (part.PartNumber !== index + 1 || !part.ETag || part.Size !== expected) throw new Error("Uma parte do vídeo ficou incompleta. Retome o envio.");
    return { PartNumber: index + 1, ETag: part.ETag };
  });
}