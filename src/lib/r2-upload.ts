import { R2_PART_BYTES, assertSameUpload, pendingUploadKey, readPendingUpload, r2SafeFileName, type MultipartCall, type PendingR2Upload } from "./r2-multipart";

export interface R2UploadOptions { call: MultipartCall; owner: string; signal: AbortSignal; onProgress: (sent: number, total: number) => void; storageKey?: string; projectId?: string; clipId?: string }
export function putR2Part(url: string, blob: Blob, signal: AbortSignal, onProgress: (sent: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const finish = () => signal.removeEventListener("abort", abort);
    xhr.open("PUT", url);
    xhr.timeout = 180000;
    xhr.upload.onprogress = (event) => onProgress(event.loaded);
    xhr.onload = () => {
      finish();
      if (xhr.status < 200 || xhr.status >= 300) { reject(new Error(`O R2 recusou uma parte do vídeo (${xhr.status}). Confira a permissão de escrita.`)); return; }
      const etag = xhr.getResponseHeader("ETag");
      if (!etag) { reject(new Error("O R2 recebeu a parte, mas não expôs o ETag. Configure o CORS do bucket para expor ETag e permitir GET, HEAD e PUT na origem deste aplicativo.")); return; }
      resolve(etag);
    };
    xhr.onerror = () => { finish(); reject(new TypeError("A conexão com o R2 foi interrompida. Confira a internet e o CORS do bucket (GET, HEAD e PUT; cabeçalho ETag exposto).")); };
    xhr.ontimeout = () => { finish(); reject(new TypeError("A conexão com o R2 demorou demais. Retome o envio.")); };
    xhr.onabort = () => { finish(); reject(new DOMException("Envio cancelado", "AbortError")); };
    signal.addEventListener("abort", abort, { once: true });
    xhr.send(blob);
  });
}

export async function uploadR2File(file: File, options: R2UploadOptions): Promise<PendingR2Upload> {
  const storageKey = options.storageKey ?? pendingUploadKey(options.owner);
  const run = async () => {
    let pending: PendingR2Upload | null = null;
    if (options.storageKey) {
      const raw = localStorage.getItem(storageKey);
      if (raw) { const { pendingSchema } = await import("./r2-multipart"); const saved = pendingSchema.safeParse(JSON.parse(raw)); if (saved.success && saved.data.owner === options.owner) pending = saved.data; }
    } else pending = readPendingUpload(options.owner);
    const persist = (value: PendingR2Upload) => {
      try { localStorage.setItem(storageKey, JSON.stringify(value)); }
      catch { throw new Error("Não foi possível guardar a retomada neste navegador. Libere o armazenamento local e tente novamente."); }
    };
    if (pending) assertSameUpload(file, pending);
    if (!pending) {
      options.signal.throwIfAborted();
      const requestId = crypto.randomUUID();
      const key = options.projectId ? `clips/${options.owner}/${options.projectId}/${requestId}/${r2SafeFileName(file.name)}` : `temp/${options.owner}/${requestId}/${r2SafeFileName(file.name)}`;
      pending = { owner: options.owner, key, requestId, uploadId: "initializing", fileName: file.name, fileSize: file.size, contentType: file.type || "video/mp4", completedParts: [], complete: false };
      // Persist before even starting the RPC, so F5 during initialization can reuse the same request.
      persist(pending);
    }
    if (pending.uploadId !== "initializing") {
      const resumed = await options.call({ data: { action: "resume_multipart", key: pending.key, uploadId: pending.uploadId } });
      pending = { ...pending, completedParts: resumed.parts ?? [], complete: resumed.complete === true };
      persist(pending);
    } else {
      options.signal.throwIfAborted();
      const init = await options.call({ data: { action: "init_multipart", fileName: file.name, fileSize: file.size, contentType: file.type || "video/mp4", ...(pending.requestId ? { requestId: pending.requestId } : {}), ...(options.projectId ? { projectId: options.projectId } : {}), ...(options.clipId ? { clipId: options.clipId } : {}) } });
      if (!init.key || !init.uploadId) throw new Error("Não foi possível iniciar o envio R2.");
      pending = { ...pending, key: init.key, uploadId: init.uploadId, complete: init.complete === true };
      try { persist(pending); } catch (error) { await options.call({ data: { action: "abort_multipart", key: pending.key, uploadId: pending.uploadId } }); throw error; }
    }
    const current = pending;
    let sent = current.completedParts.reduce((sum, part) => sum + Math.min(R2_PART_BYTES, file.size - (part.PartNumber - 1) * R2_PART_BYTES), 0);
    options.onProgress(current.complete ? file.size : sent, file.size);
    if (current.complete) return current;
    for (let partNumber = 1; partNumber <= Math.ceil(file.size / R2_PART_BYTES); partNumber++) {
      if (current.completedParts.some((part) => part.PartNumber === partNumber)) continue;
      const blob = file.slice((partNumber - 1) * R2_PART_BYTES, Math.min(file.size, partNumber * R2_PART_BYTES));
      let etag: string | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        options.signal.throwIfAborted();
        try {
          const signed = await options.call({ data: { action: "sign_part", key: current.key, uploadId: current.uploadId, partNumber } });
          if (!signed.url) throw new Error("Não foi possível autorizar esta parte do vídeo.");
          etag = await putR2Part(signed.url, blob, options.signal, (loaded) => options.onProgress(sent + loaded, file.size));
          break;
        } catch (error) {
          if (options.signal.aborted || !(error instanceof TypeError) || attempt === 2) throw error;
          await new Promise<void>((resolve) => setTimeout(resolve, (attempt + 1) * 1000));
        }
      }
      if (!etag) throw new Error("Não foi possível confirmar a parte enviada.");
      current.completedParts.push({ PartNumber: partNumber, ETag: etag });
      current.completedParts.sort((a,b) => a.PartNumber - b.PartNumber);
      persist(current);
      sent += blob.size;
      options.onProgress(sent, file.size);
    }
    options.signal.throwIfAborted();
    await options.call({ data: { action: "complete_multipart", key: current.key, uploadId: current.uploadId, parts: current.completedParts } });
    current.complete = true;
    persist(current);
    return current;
  };
  const safeRun = async () => {
    try { return await run(); }
    catch (error) {
      if (options.signal.aborted) {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const { pendingSchema } = await import("./r2-multipart");
          const saved = pendingSchema.safeParse(JSON.parse(raw));
          if (saved.success && !saved.data.complete) {
            try { await options.call({ data: { action: "abort_multipart", key: saved.data.key, uploadId: saved.data.uploadId } }); localStorage.removeItem(storageKey); }
            catch { /* Keep the checkpoint so the user can retry cancellation. */ }
          }
        }
      }
      throw error;
    }
  };
  if (navigator.locks) return navigator.locks.request(storageKey, { ifAvailable: true }, (lock) => {
    if (!lock) throw new Error("Este envio está aberto em outra aba. Continue por lá ou feche a outra aba.");
    return safeRun();
  });
  return safeRun();
}