import { AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListMultipartUploadsCommand, ListPartsCommand, UploadPartCommand, UploadPartCopyCommand, type S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { decryptR2Secret } from "./r2-crypto.server";
import { r2Client, readR2Usage } from "./r2.server";
import { assertOwnerKey, r2SafeFileName, R2_PART_BYTES, R2_PART_URL_SECONDS, R2_READ_URL_SECONDS, validateUploadedParts, type MultipartAction, type MultipartResult } from "./r2-multipart";
import { enqueueR2Job } from "./processing.server";

type Client = SupabaseClient<Database>;
const check = (error: { message: string; code?: string; details?: string; hint?: string } | null) => {
  if (error) {
    console.error("[r2-multipart] Falha ao salvar estado no banco:", {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    });
    throw new Error("Não foi possível salvar o estado do envio R2. Tente novamente.", { cause: error });
  }
};
export async function listR2Parts(client: S3Client, bucket: string, key: string, uploadId: string) {
  const parts: { PartNumber?: number | undefined; ETag?: string | undefined; Size?: number | undefined }[] = [];
  let marker: string | undefined;
  do {
    const page = await client.send(new ListPartsCommand({ Bucket: bucket, Key: key, UploadId: uploadId, ...(marker ? { PartNumberMarker: marker } : {}) }));
    parts.push(...(page.Parts ?? []));
    if (!page.IsTruncated) break;
    const next = page.NextPartNumberMarker;
    if (!next || next === marker) throw new Error("Não foi possível conferir todas as partes do envio.");
    marker = next;
  } while (marker);
  return parts;
}
async function copyLargeObject(client: S3Client, bucket: string, from: string, to: string, size: number, contentType: string) {
  const created = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: to, ContentType: contentType }));
  if (!created.UploadId) throw new Error("Não foi possível preservar o vídeo para reedição.");
  const uploadId = created.UploadId;
  try {
    const parts: { PartNumber: number; ETag: string }[] = [];
    const chunk = 100 * 1024 * 1024;
    for (let offset = 0; offset < size; offset += chunk) {
      const PartNumber: number = parts.length + 1;
      const copied = await client.send(new UploadPartCopyCommand({ Bucket: bucket, Key: to, UploadId: uploadId, PartNumber, CopySource: `${bucket}/${from.split("/").map(encodeURIComponent).join("/")}`, CopySourceRange: `bytes=${offset}-${Math.min(size - 1, offset + chunk - 1)}` }));
      const ETag = copied.CopyPartResult?.ETag;
      if (!ETag) throw new Error("A cópia privada do vídeo ficou incompleta.");
      parts.push({ PartNumber, ETag });
    }
    await client.send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: to, UploadId: uploadId, MultipartUpload: { Parts: parts } }));
  } catch (error) {
    await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: to, UploadId: uploadId })).catch(() => {});
    throw error;
  }
}
export async function handleR2Multipart(data: MultipartAction, userId: string, user: Client, admin: Client, encryptionKey: string): Promise<MultipartResult> {
  if ("key" in data) assertOwnerKey(data.key, userId);
  const { data: cfg, error: configError } = await admin.from("user_r2_configs").select("id, account_id, bucket_name, access_key_id, encrypted_secret_key, is_connected, updated_at").eq("user_id", userId).maybeSingle();
  check(configError);
  if (!cfg?.is_connected) throw new Error("Conecte seu Cloudflare R2 antes de enviar novos vídeos.");
  const config = { account_id: cfg.account_id, bucket_name: cfg.bucket_name, access_key_id: cfg.access_key_id, secret_access_key: await decryptR2Secret(cfg.encrypted_secret_key, encryptionKey, userId) };
  const client = r2Client(config), bucket = cfg.bucket_name;
  try {
   if (data.action === "init_multipart") {
      if (!!data.projectId !== !!data.clipId) throw new Error("Informe o projeto e o corte juntos.");
      if (data.projectId) {
        const { data: project, error } = await admin.from("clipadas_projects").select("id, clips").eq("id", data.projectId).eq("user_id", userId).maybeSingle(); check(error);
        const clips = project?.clips as unknown as { id: string }[] | undefined;
        if (!project || !clips?.some((clip) => clip.id === data.clipId)) throw new Error("Corte não encontrado na sua conta.");
      }
      const requestId = data.requestId ?? crypto.randomUUID();
      const key = data.projectId ? `clips/${userId}/${data.projectId}/${requestId}/${r2SafeFileName(data.fileName)}` : `temp/${userId}/${requestId}/${r2SafeFileName(data.fileName)}`;
      const existing = await admin.from("r2_uploads").select("id, file_size, file_name, upload_id, status").eq("object_key", key).eq("user_id", userId).maybeSingle(); check(existing.error);
      if (existing.data) {
        if (existing.data.file_name !== data.fileName) throw new Error("Este envio pertence a outro arquivo.");
        if (existing.data.status === "aborted" || existing.data.status === "deleted") throw new Error("Este envio foi cancelado. Inicie um novo envio.");
        if (existing.data.file_size !== data.fileSize && existing.data.status !== "complete") {
          const updatedSize = await admin.from("r2_uploads").update({ file_size: data.fileSize }).eq("id", existing.data.id).eq("user_id", userId);
          check(updatedSize.error);
        }
        if (existing.data.upload_id) return { key, uploadId: existing.data.upload_id, complete: existing.data.status === "complete" };
      } else {
        const usage = await readR2Usage(config);
        const refreshed = await admin.rpc("reconcile_r2_usage", { p_owner: userId, p_observed: usage, p_before: cfg.updated_at }); check(refreshed.error);
        const reserved = await admin.rpc("reserve_r2_upload", { p_owner: userId, p_key: key, p_name: data.fileName, p_size: data.fileSize, p_type: data.contentType, p_purpose: data.projectId ? "clip" : "source", ...(data.projectId ? { p_project: data.projectId } : {}), ...(data.clipId ? { p_clip: data.clipId } : {}) });
        if (reserved.error) throw new Error(reserved.error.message.includes("Espaço insuficiente") ? "Espaço insuficiente no R2: este envio ultrapassa o limite seguro de 8,5 GB." : `Não foi possível reservar espaço no R2 (${reserved.error.message}).`, { cause: reserved.error });
      }
      try {
        const lost = await client.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: key }));
        const recovered = lost?.Uploads?.find((upload) => upload.Key === key && upload.UploadId)?.UploadId;
        const result = recovered ? { UploadId: recovered } : await client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: data.contentType }));
        if (!result.UploadId) throw new Error("R2 não iniciou o envio.");
        const saved = await admin.from("r2_uploads").update({ upload_id: result.UploadId, status: "uploading", file_size: data.fileSize }).eq("object_key", key).eq("user_id", userId).select("id, upload_id").maybeSingle();
        if (saved.error) throw new Error(`Falha ao salvar upload_id no banco: ${saved.error.message}`);
        if (!saved.data) throw new Error("Registro de upload não encontrado após reserva.");
        return { key, uploadId: saved.data.upload_id || result.UploadId };
      } catch (error) { throw error; }
    }
    if (data.action === "cleanup_project") {
      const { data: project, error } = await user.from("clipadas_projects").select("id, video_path, video_storage, clips, r2_exports").eq("id", data.projectId).eq("user_id", userId).maybeSingle(); check(error);
      if (!project || project.video_storage !== "r2") return { cleaned: false };
      const clips = project.clips as unknown as { id: string }[];
      const exports = project.r2_exports as Record<string, string>;
      if (!clips.length || !clips.every((clip) => typeof exports[clip.id] === "string")) return { cleaned: false };
      const { data: source, error: sourceError } = await admin.from("r2_uploads").select("*").eq("user_id", userId).eq("config_id", cfg.id).eq("project_id", project.id).eq("object_key", project.video_path).eq("purpose", "source").eq("status", "complete").maybeSingle(); check(sourceError);
      if (!source) return { cleaned: false };
      for (const clip of clips) {
        const key = exports[clip.id]; if (!key) return { cleaned: false };
        assertOwnerKey(key, userId);
        await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      }
      let oldKey = source.cleanup_key;
      let durableKey = source.object_key;
      if (source.object_key.startsWith("temp/")) {
        oldKey = source.object_key;
        durableKey = `clips/${userId}/${project.id}/source/${r2SafeFileName(source.file_name)}`;
        const existing = await admin.from("r2_uploads").select("id, status").eq("object_key", durableKey).eq("user_id", userId).eq("config_id", cfg.id).maybeSingle(); check(existing.error);
        if (!existing.data) {
          const reserved = await admin.rpc("reserve_r2_upload", { p_owner: userId, p_key: durableKey, p_name: source.file_name, p_size: source.file_size, p_type: source.content_type, p_purpose: "source", p_project: project.id });
          if (reserved.error?.message.includes("Espaço insuficiente")) return { cleaned: false, cleanupPending: true };
          check(reserved.error);
        }
        if (existing.data?.status !== "complete") {
          await copyLargeObject(client, bucket, oldKey, durableKey, source.file_size, source.content_type);
          const finished = await admin.rpc("finish_r2_upload", { p_owner: userId, p_key: durableKey, p_status: "complete" }); check(finished.error);
        }
        const moved = await admin.rpc("move_r2_source", { p_owner: userId, p_project: project.id, p_new_key: durableKey, p_old_key: oldKey }); check(moved.error);
      }
      if (oldKey) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: oldKey }));
        const removed = await admin.rpc("finish_r2_upload", { p_owner: userId, p_key: oldKey, p_status: "deleted" }); check(removed.error);
        const cleaned = await admin.from("r2_uploads").update({ cleanup_key: null }).eq("object_key", durableKey).eq("user_id", userId); check(cleaned.error);
      }
      return { cleaned: true, key: durableKey };
    }
    const { data: item, error } = await user.from("r2_uploads").select("*").eq("object_key", data.key).eq("user_id", userId).eq("config_id", cfg.id).maybeSingle(); check(error);
    if (!item) {
      if (data.action === "abort_multipart" && data.uploadId === "initializing") {
        const cancelled = await admin.from("r2_uploads").insert({ user_id: userId, config_id: cfg.id, object_key: data.key, file_name: data.key.split("/").at(-1) ?? "cancelled.mp4", file_size: 1, content_type: "video/mp4", purpose: "source", status: "aborted" });
        if (cancelled.error?.code === "23505") return handleR2Multipart(data, userId, user, admin, encryptionKey);
        check(cancelled.error);
        return { key: data.key };
      }
      throw new Error("Envio R2 não encontrado na sua conta.");
    }
    if ("uploadId" in data && item.upload_id !== data.uploadId && !(data.action === "abort_multipart" && data.uploadId === "initializing")) throw new Error("Identificador do envio R2 inválido.");
    if (data.action === "get_signed_url") {
      if (item.status !== "complete") throw new Error("O arquivo ainda não está disponível.");
      return { url: await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: item.object_key }), { expiresIn: R2_READ_URL_SECONDS }) };
    }
    if (data.action === "register_source") {
      if (item.status !== "complete" || item.purpose !== "source") throw new Error("Conclua o envio do vídeo antes de criar o projeto.");
      const id = item.project_id ?? item.id;
      const { data: existing } = await user.from("clipadas_projects").select("id").eq("id", id).eq("user_id", userId).maybeSingle();
      if (!existing) {
        const safeDuration = Math.max(0, Math.round(Number(data.duration) || 0));
        const safeChannel = String(data.channel || "").trim() || "DEFAULT";
        const created = await user.from("clipadas_projects").insert({
          id,
          user_id: userId,
          channel: safeChannel,
          video_path: item.object_key,
          video_storage: "r2",
          video_name: item.file_name,
          duration: safeDuration,
          cues: data.cues as unknown as Json,
        });
        if (created.error) {
          console.error("[register_source] Falha no insert de clipadas_projects:", {
            message: created.error.message,
            code: created.error.code,
            details: created.error.details,
            hint: created.error.hint,
            id,
            userId,
            safeDuration,
            safeChannel,
          });
        }
        check(created.error);
      }

      const linked = await admin
        .from("r2_uploads")
        .update({ project_id: id })
        .eq("id", item.id)
        .eq("user_id", userId);
      if (linked.error) {
        console.error("[register_source] Falha no update de r2_uploads:", {
          message: linked.error.message,
          code: linked.error.code,
          details: linked.error.details,
          hint: linked.error.hint,
          uploadId: item.id,
          projectId: id,
          userId,
        });
      }
      check(linked.error);
      await enqueueR2Job(admin, userId, id, item.object_key, data.duration);
      return { key: item.object_key, projectId: id };
    }
    if (data.action === "delete_object") {
      const refs = await user.from("clipadas_projects").select("id, video_path, r2_exports").eq("user_id", userId); check(refs.error);
      if (data.originalProjectId) {
        if (data.confirmed !== true || item.purpose !== "source" || item.project_id !== data.originalProjectId) throw new Error("Confirme a exclusão somente do original deste projeto.");
        if (refs.data?.some((p) => Object.values((p.r2_exports ?? {}) as Record<string,string>).includes(item.object_key) || (p.video_path === item.object_key && p.id !== data.originalProjectId))) throw new Error("Não é permitido excluir um corte final ou o original de outro projeto.");
        const claimed = await admin.rpc("claim_original_deletion", { p_owner: userId, p_project: data.originalProjectId, p_key: item.object_key });
        if (claimed.error) throw new Error("Aguarde o processamento antes de excluir o original ou reabra o projeto para conferir a fonte.");
        let objectDeleted = false;
        try {
          await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: item.object_key })); objectDeleted = true;
          const removed = await admin.rpc("finish_r2_upload", { p_owner: userId, p_key: item.object_key, p_status: "deleted" }); check(removed.error);
          const marked = await admin.from("clipadas_projects").update({ original_deleted_at: new Date().toISOString(), original_delete_pending: false }).eq("id", data.originalProjectId).eq("user_id", userId).eq("video_path", item.object_key); check(marked.error);
          return { key: item.object_key };
        } catch (failure) {
          if (!objectDeleted) { const released = await admin.from("clipadas_projects").update({ original_delete_pending: false }).eq("id", data.originalProjectId).eq("user_id", userId); check(released.error); }
          throw failure;
        }
      }
      if (refs.data?.some((p) => p.video_path === item.object_key || Object.values((p.r2_exports ?? {}) as Record<string,string>).includes(item.object_key))) throw new Error("Este arquivo ainda é necessário para o projeto. Os temporários são removidos após salvar todos os cortes.");
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: item.object_key }));
      const removed = await admin.rpc("finish_r2_upload", { p_owner: userId, p_key: item.object_key, p_status: "deleted" }); check(removed.error);
      return { key: item.object_key };
    }
    if (data.action === "abort_multipart") {
      if (item.status === "complete") throw new Error("O envio já foi concluído.");
      if (item.status !== "aborted") {
        if (item.upload_id) await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: item.object_key, UploadId: item.upload_id }));
        else {
          const list = await client.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: item.object_key }));
          for (const upload of list.Uploads ?? []) if (upload.Key === item.object_key && upload.UploadId) await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: item.object_key, UploadId: upload.UploadId }));
        }
      }
      const cancelled = await admin.rpc("finish_r2_upload", { p_owner: userId, p_key: item.object_key, p_status: "aborted" }); check(cancelled.error);
      return { key: data.key };
    }
    if (item.status === "aborted" || item.status === "deleted") throw new Error("Este envio foi cancelado. Inicie um novo envio.");
    if (data.action === "sign_part") {
      if (item.status !== "uploading" || data.partNumber > Math.ceil(item.file_size / R2_PART_BYTES)) throw new Error("Número de parte inválido para este vídeo.");
      const size = Math.min(R2_PART_BYTES, item.file_size - (data.partNumber - 1) * R2_PART_BYTES);
      return { url: await getSignedUrl(client, new UploadPartCommand({ Bucket: bucket, Key: item.object_key, UploadId: data.uploadId, PartNumber: data.partNumber, ContentLength: size }), { expiresIn: R2_PART_URL_SECONDS, signableHeaders: new Set(["content-length"]) }) };
    }
    const finishUpload = async () => {
      const finished = await admin.rpc("finish_r2_upload", { p_owner: userId, p_key: item.object_key, p_status: "complete" }); check(finished.error);
      if (item.purpose === "clip" && item.project_id && item.clip_id) {
        const registered = await admin.rpc("register_r2_export", { p_owner: userId, p_project: item.project_id, p_clip: item.clip_id, p_key: item.object_key }); check(registered.error);
      }
      return { key: item.object_key, complete: true, parts: [] };
    };
    if (item.status === "complete") return finishUpload();
    let parts;
    try { parts = await listR2Parts(client, bucket, item.object_key, data.uploadId); }
    catch (error) {
      if (error instanceof Error && error.name === "NoSuchUpload") {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: item.object_key }));
        if (head.ContentLength === item.file_size) return finishUpload();
      }
      throw error;
    }
    if (data.action === "resume_multipart") return { key: item.object_key, complete: false, parts: parts.filter((part) => part.PartNumber && part.ETag && part.Size === Math.min(R2_PART_BYTES, item.file_size - ((part.PartNumber ?? 1) - 1) * R2_PART_BYTES)).map((part) => ({ PartNumber: part.PartNumber ?? 0, ETag: part.ETag ?? "" })) };
    const verified = validateUploadedParts(parts, item.file_size);
    if (data.parts.length !== verified.length || data.parts.some((part,index) => part.PartNumber !== verified[index]?.PartNumber || part.ETag !== verified[index]?.ETag)) throw new Error("As partes salvas não correspondem ao envio. Retome para conferir novamente.");
    await client.send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: item.object_key, UploadId: data.uploadId, MultipartUpload: { Parts: verified } }));
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: item.object_key }));
    if (head.ContentLength !== item.file_size) throw new Error("O tamanho do vídeo salvo não corresponde ao arquivo original.");
    return finishUpload();
  } catch (error) {
    if (error && typeof error === "object" && "$metadata" in error) {
      const code = (error.$metadata as { httpStatusCode?: number }).httpStatusCode;
      if (code === 401 || code === 403) throw new Error("O R2 recusou a operação. Use chaves com permissão de leitura e escrita de objetos neste bucket.", { cause: error });
      if (code === 404) throw new Error("O envio ou arquivo não existe mais no R2. Cancele este envio e selecione o vídeo novamente.", { cause: error });
      throw new Error("O R2 não respondeu. Seu envio foi preservado; tente retomar quando a conexão voltar.", { cause: error });
    }
    throw error;
  } finally { client.destroy(); }
}
