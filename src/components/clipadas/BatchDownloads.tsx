import { useEffect, useRef, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useServerFn } from "@tanstack/react-start";
import { clipCaptionStyle, clipWatermarkStyle, loadWatermarkImage, useStore } from "@/lib/clipadas-store";
import { renderAndSaveR2Clip } from "@/lib/r2-export";
import { r2Multipart } from "@/lib/r2-multipart.functions";
import { renderClipBatch } from "@/lib/clip-batch";
import { deliverFile } from "@/lib/downloads";

export function BatchDownloads() {
  const store = useStore();
  const multipart = useServerFn(r2Multipart);
  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { controller.current?.abort(); setResult(null); setProgress(null); }, [store.projectId, store.clips]);

  async function prepare() {
    const abort = new AbortController(); controller.current = abort;
    setResult(null); setError(null); setProgress("Preparando cortes…");
    try {
      const blob = await renderClipBatch(store.clips, async (clip, onProgress) => {
        const watermark = clipWatermarkStyle(clip, store.watermarkDefault);
        const watermarkImage = watermark.imagePath ? await loadWatermarkImage(watermark.imagePath) : null;
        return renderAndSaveR2Clip({ clip, channel: store.session?.channel ?? "", style: clipCaptionStyle(clip, store.captionDefault), watermark, watermarkImage, sourceUrl: store.sourceUrl, signal: abort.signal, onProgress }, store.projects.find((project) => project.id === store.projectId), multipart);
      }, abort.signal, (completed, total, percent) => {
        setProgress(completed === total ? "Preparando ZIP…" : `Exportando corte ${completed + 1} de ${total} · ${percent}%`);
      });
      if (!abort.signal.aborted) setResult(blob);
    } catch (failure) {
      if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "Não foi possível exportar os cortes.");
    } finally {
      if (controller.current === abort) { controller.current = null; setProgress(null); }
    }
  }

  return <div className="flex flex-wrap items-center gap-2">
    {progress ? <><Loader2 className="w-4 h-4 text-cyan animate-spin" /><span role="status" className="text-xs">{progress}</span><Button variant="ghost" size="icon" aria-label="Cancelar exportação de todos" title="Cancelar exportação de todos" onClick={() => controller.current?.abort()}><X /></Button></>
      : result ? <Button variant="outline" onClick={() => void deliverFile(result, "clipadas-cortes.zip").catch(() => setError("Não foi possível baixar o ZIP."))}><Download />Baixar todos (ZIP)</Button>
      : <Button variant="outline" disabled={!store.sourceUrl || !store.clips.length} onClick={() => void prepare()}><Download />Exportar todos ({store.clips.length})</Button>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>;
}