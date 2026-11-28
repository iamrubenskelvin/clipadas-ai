import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import type { Clip, Session } from "./clipadas";
import type { TranscriptCue } from "./transcript";
import { fileStem } from "./clip-media";
import { isNetworkFailure, retryOnNetworkFailure } from "./asr/retry";
import { MARQVI_STYLE, normalizeCaptionStyle, withCaptionPosition, type CaptionStyle } from "./caption-style";
import { DEFAULT_WATERMARK, normalizeWatermarkStyle, watermarkFileError, type WatermarkStyle } from "./watermark-style";
import { pendingUploadKey, type MultipartCall } from "./r2-multipart";
import { uploadR2File } from "./r2-upload";
import { r2Multipart } from "./r2-multipart.functions";

type Project = Database["public"]["Tables"]["clipadas_projects"]["Row"];
interface State { session: Session | null; clips: Clip[]; projectId: string | null; sourceUrl: string | undefined; sourceDuration: number | undefined; sourceName: string; cues: TranscriptCue[]; saving: boolean; error: string | null; projects: Project[]; captionDefault: CaptionStyle; watermarkDefault: WatermarkStyle | null }
const empty: State = { session: null, clips: [], projectId: null, sourceUrl: undefined, sourceDuration: undefined, sourceName: "", cues: [], saving: false, error: null, projects: [], captionDefault: MARQVI_STYLE, watermarkDefault: null };
let state = empty;
const subscribers = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let localSource: string | undefined;
let sourceRefreshTimer: ReturnType<typeof setTimeout> | undefined;
const BUCKET = "clipadas-videos", RECOVERY_TOAST = "clipadas-recovery";
/** Shows one recovery notice that is replaced on each new attempt instead of stacking. */
const recoveryToast = (what: string) => (attempt: number, attempts: number) => { toast.loading(`Conexão interrompida; ${what} (tentativa ${attempt} de ${attempts})`, { id: RECOVERY_TOAST }); };
/** Sends a file to its unique private path, resending after a dropped connection without creating a second copy. */
async function uploadFile(path: string, file: File, contentType: string, onRetry: (attempt: number, attempts: number) => void, giveUp: (real: string) => string) {
  return retryOnNetworkFailure(async (attempt) => {
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType });
    if (error && isNetworkFailure(error)) throw error;
    // The path is unique to this upload, so "already exists" on a retry means the cut attempt did arrive: reuse it.
    if (error && attempt > 1 && /already exists|duplicate/i.test(error.message)) return null;
    return error;
  }, onRetry, { giveUp });
}
/** Downloads a private file, trying again after a dropped connection. */
async function downloadFile(path: string, onRetry: (attempt: number, attempts: number) => void, giveUp: (real: string) => string) {
  return retryOnNetworkFailure(async () => {
    const response = await supabase.storage.from(BUCKET).download(path);
    if (response.error && isNetworkFailure(response.error)) throw response.error;
    return response;
  }, onRetry, { giveUp });
}
function emit() { for (const callback of subscribers) callback(); }
export function setState(updater: (value: State) => State) { state = updater(state); emit(); }
export function resetStore() { clearTimeout(saveTimer); clearTimeout(sourceRefreshTimer); if (localSource) URL.revokeObjectURL(localSource); localSource = undefined; state = empty; emit(); }
export function useStore() { return useSyncExternalStore((callback) => { subscribers.add(callback); return () => { subscribers.delete(callback); }; }, () => state, () => empty); }
export async function loadProjects() {
  await loadCaptionDefault();
  const { data, error } = await supabase.from("clipadas_projects").select("*").order("created_at", { ascending: false }).limit(25);
  if (error) { setState((s) => ({ ...s, error: error.message })); return; }
  setState((s) => ({ ...s, projects: data ?? [] }));
  const latest = data?.[0];
  // The list above stays on screen, so a failed automatic reopen can be retried by clicking the video.
  if (latest && !state.projectId) await openProject(latest).catch((failure: unknown) => { toast.error(failure instanceof Error ? failure.message : "Não foi possível abrir o projeto."); });
}
export async function openProject(project: Project, localUrl?: string) {
  clearTimeout(saveTimer);
  clearTimeout(sourceRefreshTimer);
  let signedUrl: string | undefined;
  const hasSource = !project.original_deleted_at && !project.original_delete_pending && project.video_storage !== "youtube";
  if (hasSource && !localUrl && project.video_storage === "r2") {
    signedUrl = (await r2Multipart({ data: { action: "get_signed_url", key: project.video_path } })).url;
    if (!signedUrl) throw new Error("Não foi possível abrir o vídeo privado do R2.");
  }
  const response = !hasSource || localUrl || signedUrl ? null : await downloadFile(project.video_path, recoveryToast("tentando abrir o vídeo de novo"), (real) => `A conexão caiu ao abrir o vídeo salvo (${real}). Verifique a internet e abra o projeto de novo.`).finally(() => toast.dismiss(RECOVERY_TOAST));
  if (response?.error) throw new Error("Não foi possível abrir o vídeo privado. Entre novamente e reabra o projeto.");
  if (localSource) URL.revokeObjectURL(localSource);
  localSource = hasSource ? localUrl ?? signedUrl ?? (response?.data ? URL.createObjectURL(response.data) : undefined) : undefined;
  setState((s) => ({ ...s, projectId: project.id, sourceUrl: localSource, sourceDuration: project.duration, sourceName: project.video_name, cues: project.cues as unknown as TranscriptCue[], clips: (project.clips as unknown as Clip[]).map((clip) => ({ ...clip, censor: clip.censor === true, captionStyle: clipCaptionStyle(clip, s.captionDefault), watermarkStyle: normalizeWatermarkStyle(clip.watermarkStyle, { ...DEFAULT_WATERMARK, opacity: clip.watermark ?? DEFAULT_WATERMARK.opacity }) })), error: null,
    session: { platform: "youtube", url: "", channel: project.channel, sensitivity: "padrao", isLive: false } }));
  if (hasSource && project.video_storage === "r2") {
    const renew = async () => {
      if (state.projectId !== project.id) return;
      try {
        const latest = await supabase.from("clipadas_projects").select("video_path,original_deleted_at,original_delete_pending").eq("id", project.id).single();
        if (latest.error || !latest.data) throw new Error("Não foi possível renovar o acesso privado ao vídeo.");
        if (latest.data.original_deleted_at || latest.data.original_delete_pending) { setState((s) => ({ ...s, sourceUrl: undefined })); return; }
        const signed = await r2Multipart({ data: { action: "get_signed_url", key: latest.data.video_path } });
        if (!signed.url) throw new Error("Não foi possível renovar o acesso privado ao vídeo.");
        if (state.projectId !== project.id) return;
        setState((s) => ({ ...s, sourceUrl: signed.url }));
        sourceRefreshTimer = setTimeout(() => void renew(), 110 * 60 * 1000);
      } catch {
        if (state.projectId === project.id) sourceRefreshTimer = setTimeout(() => void renew(), 30000);
      }
    };
    sourceRefreshTimer = setTimeout(() => void renew(), 110 * 60 * 1000);
  }
}
export async function uploadProject(file: File, duration: number, cues: TranscriptCue[], channel: string, onStep: (step: string) => void = () => {}, r2?: { call: MultipartCall; signal: AbortSignal; onProgress: (sent: number, total: number) => void }): Promise<string> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Entre na sua conta para salvar e analisar o vídeo.");
  if (r2) {
    const uploaded = await uploadR2File(file, { ...r2, owner: data.user.id });
    r2.signal.throwIfAborted();
    onStep("Salvando o projeto privado no R2");
    const saved = await r2.call({ data: { action: "register_source", key: uploaded.key, duration, channel, cues } });
    if (!saved.projectId) throw new Error("O vídeo foi enviado, mas o projeto não foi salvo. Retome para tentar novamente.");
    const { data: project, error } = await supabase.from("clipadas_projects").select().eq("id", saved.projectId).single();
    if (error || !project) throw new Error("Não foi possível abrir o projeto salvo. Retome o envio para tentar novamente.");
    await openProject(project, URL.createObjectURL(file));
    localStorage.removeItem(pendingUploadKey(data.user.id));
    await loadProjects();
    return project.id;
  }
  const id = crypto.randomUUID();
  const path = `${data.user.id}/${id}/${fileStem(file.name)}`;
  const lost = (real: string) => `a conexão caiu durante o envio (${real}). Verifique a internet e tente de novo.`;
  let uploadError: { message: string } | null;
  try { uploadError = await uploadFile(path, file, file.type || "video/mp4", (attempt, attempts) => onStep(`Conexão interrompida; reenviando o vídeo (tentativa ${attempt} de ${attempts})`), lost); }
  catch (failure) { void supabase.storage.from(BUCKET).remove([path]); throw new Error(`Não foi possível salvar o vídeo: ${failure instanceof Error ? failure.message : String(failure)}`); }
  if (uploadError) throw new Error(`Não foi possível salvar o vídeo: ${uploadError.message}`);
  const { data: project, error } = await retryOnNetworkFailure(async (attempt) => {
    const created = await supabase.from("clipadas_projects").insert({ id, user_id: data.user.id, channel, video_path: path, video_name: file.name, duration, cues: cues as unknown as Json }).select().single();
    if (created.error && isNetworkFailure(created.error)) throw new TypeError(created.error.message);
    // A retry that finds this id already saved means the cut attempt created the project: read it instead of creating another.
    if (created.error?.code === "23505" && attempt > 1) return supabase.from("clipadas_projects").select().eq("id", id).single();
    return created;
  }, (attempt, attempts) => onStep(`Conexão interrompida; salvando o projeto de novo (tentativa ${attempt} de ${attempts})`), { giveUp: lost }).catch((failure: unknown) => ({ data: null, error: { message: `Não foi possível criar o projeto: ${failure instanceof Error ? failure.message : String(failure)}` } }));
  if (error || !project) { await supabase.storage.from(BUCKET).remove([path]); throw new Error(error?.message ?? "Não foi possível criar o projeto."); }
  await openProject(project, URL.createObjectURL(file));
  await loadProjects();
  return id;
}
/** Attach a validated, user-imported SRT/VTT to an already saved project (no new upload). */
export async function saveProjectCues(projectId: string, cues: TranscriptCue[]): Promise<void> {
  const { error } = await supabase.from("clipadas_projects").update({ cues: cues as unknown as Json }).eq("id", projectId);
  if (error) throw new Error(`Não foi possível salvar a transcrição: ${error.message}`);
  if (state.projectId === projectId) setState((s) => ({ ...s, cues }));
}
export function updateClip(id: string, patch: Partial<Clip>) {
  setState((s) => ({ ...s, clips: s.clips.map((clip) => clip.id === id ? { ...clip, ...patch } : clip) }));
  queueSave();
}
export function queueSave() {
  clearTimeout(saveTimer);
  const id = state.projectId;
  if (!id) return;
  const clips = state.clips;
  setState((s) => ({ ...s, saving: true }));
  saveTimer = setTimeout(() => {
    void supabase.from("clipadas_projects").update({ clips: clips as unknown as Json }).eq("id", id).then(({ error }) => {
      if (state.projectId === id) setState((s) => ({ ...s, saving: false, error: error ? `Alterações não salvas: ${error.message}` : null, projects: error ? s.projects : s.projects.map((project) => project.id === id ? { ...project, clips: clips as unknown as Json } : project) }));
    });
  }, 400);
}
export function applyAnalysis(clips: Clip[]) {
  setState((s) => ({ ...s, clips: clips.map((clip) => ({ ...clip, censor: clip.censor === true, captionStyle: clipCaptionStyle(clip, s.captionDefault), watermarkStyle: clipWatermarkStyle(clip, s.watermarkDefault) })) }));
  queueSave();
}

export async function analyzeProject(projectId: string, signal: AbortSignal, onStep: (step: string) => void): Promise<Clip[]> {
  const result = await retryOnNetworkFailure(async (attempt) => {
    if (attempt > 1) {
      // The cut analysis may have finished and saved its cuts on the server: use them instead of paying for a second analysis.
      const { data: saved } = await supabase.from("clipadas_projects").select("clips").eq("id", projectId).maybeSingle();
      const clips = (saved?.clips ?? []) as unknown as Clip[];
      if (clips.length) return clips;
    }
    // A refusal reported by the server is returned, not thrown, so only dropped connections are retried.
    return requestAnalysis(projectId, signal, onStep).catch((failure: unknown) => { if (failure instanceof AnalysisRefused) return failure; throw failure; });
  }, (attempt, attempts) => onStep(`Conexão interrompida; retomando a análise (tentativa ${attempt} de ${attempts})`), { signal, waitMs: 2500, giveUp: (real) => `A conexão caiu durante a análise (${real}). Verifique a internet e tente de novo; o vídeo e a transcrição já estão salvos.` });
  if (result instanceof AnalysisRefused) throw new Error(result.message);
  applyAnalysis(result); return result;
}
class AnalysisRefused extends Error {}
async function requestAnalysis(projectId: string, signal: AbortSignal, onStep: (step: string) => void): Promise<Clip[]> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Entre na sua conta para analisar.");
  const response = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify({ projectId }), signal });
  if (!response.ok) { const failure = await response.json().catch(() => null) as { message?: string } | null; throw new AnalysisRefused(failure?.message ?? `A análise falhou (${response.status}).`); }
  if (!response.body) throw new Error("O serviço não retornou conteúdo.");
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let pending = "", result: Clip[] | null = null;
  while (true) {
    const chunk = await reader.read();
    pending += decoder.decode(chunk.value, { stream: !chunk.done });
    const lines = pending.split("\n"); pending = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as { type: string; message?: string; clips?: Clip[] };
      if (event.type === "step" && event.message) onStep(event.message);
      // What the server reports is a real analysis error, never a dropped connection: mark it so it is not retried.
      if (event.type === "error") throw new AnalysisRefused(event.message ?? "A análise foi interrompida.");
      if (event.type === "result") result = event.clips ?? [];
    }
    if (chunk.done) break;
  }
  if (result === null) throw new Error("A análise terminou sem retornar uma seleção válida.");
  return result;
}
/** The owner's saved caption style for future projects (MARQVI when none saved). */
export async function loadCaptionDefault() {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return;
  const { data } = await supabase.from("profiles").select("caption_style, watermark_style").eq("id", auth.user.id).maybeSingle();
  if (data?.caption_style) setState((s) => ({ ...s, captionDefault: normalizeCaptionStyle(data.caption_style) }));
  if (data?.watermark_style) setState((s) => ({ ...s, watermarkDefault: normalizeWatermarkStyle(data.watermark_style) }));
}
export async function saveCaptionDefault(style: CaptionStyle) {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Entre na sua conta para salvar o seu padrão.");
  const clean = normalizeCaptionStyle(style);
  const { error } = await supabase.from("profiles").upsert({ id: auth.user.id, caption_style: clean as unknown as Json });
  if (error) throw new Error(`Não foi possível salvar o padrão: ${error.message}`);
  setState((s) => ({ ...s, captionDefault: clean }));
}
/** "Aplicar a todas as legendas principais": same style on every clip of the open project. */
export function applyCaptionStyleToAll(style: CaptionStyle) {
  const clean = normalizeCaptionStyle(style);
  setState((s) => ({ ...s, clips: s.clips.map((clip) => ({ ...clip, captionStyle: clean })) }));
  queueSave();
}
export function clipCaptionStyle(clip: Clip, fallback: CaptionStyle): CaptionStyle { return normalizeCaptionStyle(clip.captionStyle, fallback); }

/** "Aplicar posição a todos os cortes": only position and size, each clip keeps its own colors and font. */
export function applyCaptionPositionToAll(style: CaptionStyle) {
  setState((s) => ({ ...s, clips: s.clips.map((clip) => ({ ...clip, captionStyle: withCaptionPosition(clipCaptionStyle(clip, s.captionDefault), style) })) }));
  queueSave();
}
/** Saves only position and size into the owner's default caption style for future projects. */
export async function saveCaptionPositionDefault(style: CaptionStyle) {
  await saveCaptionDefault(withCaptionPosition(state.captionDefault, style));
}

/** Watermark of a clip: its own settings, else the owner's saved default, else the text mark with the clip's original opacity. */
export function clipWatermarkStyle(clip: Clip, saved: WatermarkStyle | null): WatermarkStyle {
  return normalizeWatermarkStyle(clip.watermarkStyle, saved ?? { ...DEFAULT_WATERMARK, opacity: clip.watermark || DEFAULT_WATERMARK.opacity });
}
export function applyWatermarkToAll(style: WatermarkStyle) {
  const clean = normalizeWatermarkStyle(style);
  setState((s) => ({ ...s, clips: s.clips.map((clip) => ({ ...clip, watermarkStyle: clean })) }));
  queueSave();
}
export async function saveWatermarkDefault(style: WatermarkStyle) {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Entre na sua conta para salvar o seu padrão.");
  const clean = normalizeWatermarkStyle(style);
  const { error } = await supabase.from("profiles").upsert({ id: auth.user.id, watermark_style: clean as unknown as Json });
  if (error) throw new Error(`Não foi possível salvar o padrão: ${error.message}`);
  setState((s) => ({ ...s, watermarkDefault: clean }));
}
/** Stores the owner's watermark image in their private folder; returns its storage path. */
export async function uploadWatermarkImage(file: File): Promise<{ path: string; name: string }> {
  const invalid = watermarkFileError(file);
  if (invalid) throw new Error(invalid);
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Entre na sua conta para enviar a marca-d'água.");
  const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") ?? "png";
  const path = `${data.user.id}/watermarks/${crypto.randomUUID()}-${fileStem(file.name.replace(/\.[^.]+$/, ""))}.${ext}`;
  const error = await uploadFile(path, file, file.type, recoveryToast("reenviando a imagem"), (real) => `a conexão caiu durante o envio (${real}). Verifique a internet e envie a imagem de novo.`).catch((failure: unknown) => ({ message: failure instanceof Error ? failure.message : String(failure) })).finally(() => toast.dismiss(RECOVERY_TOAST));
  if (error) throw new Error(`Não foi possível salvar a imagem: ${error.message}`);
  return { path, name: file.name };
}
const watermarkImages = new Map<string, Promise<HTMLImageElement>>();
/** Downloads a private watermark image once per session and decodes it for canvas drawing. */
export function loadWatermarkImage(path: string): Promise<HTMLImageElement> {
  let pending = watermarkImages.get(path);
  if (!pending) {
    pending = (async () => {
      const { data, error } = await downloadFile(path, recoveryToast("carregando a marca-d'água de novo"), (real) => `A conexão caiu ao carregar a imagem da marca-d'água (${real}). Verifique a internet e tente de novo.`).finally(() => toast.dismiss(RECOVERY_TOAST));
      if (error || !data) throw new Error("Não foi possível carregar a imagem da marca-d'água.");
      const image = new Image();
      image.src = URL.createObjectURL(data);
      await image.decode();
      return image;
    })();
    pending.catch(() => watermarkImages.delete(path));
    watermarkImages.set(path, pending);
  }
  return pending;
}
