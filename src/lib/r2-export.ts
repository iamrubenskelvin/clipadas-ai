import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
import { renderClip } from "./clip-export";
import { pendingSchema, type MultipartCall } from "./r2-multipart";
import { uploadR2File } from "./r2-upload";
import { setState } from "./clipadas-store";
import { supabase } from "@/integrations/supabase/client";

type Project = Database["public"]["Tables"]["clipadas_projects"]["Row"];
/** Keep the existing renderer and timeline unchanged; storage happens only after real rendering. */
export async function renderAndSaveR2Clip(options: Parameters<typeof renderClip>[0], project: Project | undefined, call: MultipartCall) {
  let sourceUrl = options.sourceUrl;
  if (project?.original_deleted_at || project?.original_delete_pending) throw new Error("O original foi excluído. Baixe o corte finalizado salvo no R2.");
  if (project?.video_storage === "r2") {
    const signed = await call({ data: { action: "get_signed_url", key: project.video_path } });
    if (!signed.url) throw new Error("Não foi possível abrir o vídeo R2 para exportação.");
    sourceUrl = signed.url;
  }
  const output = await renderClip({ ...options, sourceUrl });
  if (!project || project.video_storage !== "r2") return output;
  options.signal.throwIfAborted();
  const storageKey = `clipadas:r2-export:v2:${project.user_id}:${project.id}:${options.clip.id}`;
  // Re-recording can change byte size. An old rendered upload must not be resumed with different bytes.
  const raw = localStorage.getItem(storageKey);
  if (raw) {
    const old = pendingSchema.safeParse(JSON.parse(raw));
    if (old.success && !old.data.complete) await call({ data: { action: "abort_multipart", key: old.data.key, uploadId: old.data.uploadId } });
    localStorage.removeItem(storageKey);
  }
  const file = new File([output.blob], `${options.clip.id}.${output.extension}`, { type: output.blob.type });
  await uploadR2File(file, { call, owner: project.user_id, projectId: project.id, clipId: options.clip.id, storageKey, signal: options.signal, onProgress: () => {} });
  localStorage.removeItem(storageKey);
  const latest = await supabase.from("clipadas_projects").select("r2_exports").eq("id", project.id).maybeSingle();
  if (latest.data) { const exports = latest.data.r2_exports; setState((state) => ({ ...state, projects: state.projects.map((p) => p.id === project.id ? { ...p, r2_exports: exports } : p) })); }
  try {
    const cleaned = await call({ data: { action: "cleanup_project", projectId: project.id } });
    if (cleaned.cleanupPending) toast.error("Cortes salvos; libere espaço no R2 para concluir a limpeza preservando o vídeo de reedição.");
    if (cleaned.cleaned && cleaned.key) {
      const key = cleaned.key;
      const signed = await call({ data: { action: "get_signed_url", key } });
      setState((state) => ({ ...state, projects: state.projects.map((p) => p.id === project.id ? { ...p, video_path: key } : p), ...(state.projectId === project.id && signed.url ? { sourceUrl: signed.url } : {}) }));
    }
  }
  catch { toast.error("Corte salvo no R2; a limpeza do temporário será tentada novamente na próxima exportação."); }
  window.dispatchEvent(new Event("clipadas:r2-usage-changed"));
  return output;
}
