import { useEffect, useRef, useState } from "react";
import { Copy, Download, FileText, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useServerFn } from "@tanstack/react-start";
import type { Clip } from "@/lib/clipadas";
import type { CaptionStyle } from "@/lib/caption-style";
import type { WatermarkStyle } from "@/lib/watermark-style";
import { fileStem, postText, VIDEO_WIDTH, VIDEO_HEIGHT } from "@/lib/clip-media";
import { deliverFile } from "@/lib/downloads";
import { renderAndSaveR2Clip } from "@/lib/r2-export";
import { r2Multipart } from "@/lib/r2-multipart.functions";
import { useStore } from "@/lib/clipadas-store";

export function ClipDownloads({ clip, channel, style, watermark, watermarkImage, sourceUrl }: { clip: Clip; channel: string; style: CaptionStyle; watermark: WatermarkStyle; watermarkImage: HTMLImageElement | null; sourceUrl?: string | undefined }) {
  const store = useStore(), multipart = useServerFn(r2Multipart);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ blob: Blob; extension: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    setResult(null); setProgress(null); setError(null);
    return () => { controller.current?.abort(); };
  }, [clip.start, clip.end, clip.watermark, clip.subtitle, clip.captions, clip.censor, style, watermark, watermarkImage, channel, store.projectId]);
  const project = store.projects.find((p) => p.id === store.projectId);
  const savedKey = (project?.r2_exports as Record<string, string> | undefined)?.[clip.id];
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  useEffect(() => { setSavedUrl(null); }, [store.projectId, savedKey]);
  async function savedCut(download: boolean) {
    if (!savedKey) return;
    setError(null);
    try {
      const signed = await multipart({ data: { action: "get_signed_url", key: savedKey } });
      if (!signed.url) throw new Error("Corte salvo indisponível.");
      if (!download) { setSavedUrl(signed.url); return; }
      const response = await fetch(signed.url);
      if (!response.ok) throw new Error("Não foi possível baixar o corte salvo.");
      await deliverFile(await response.blob(), `${fileStem(clip.title)}-9x16.${savedKey.split(".").at(-1) ?? "mp4"}`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Não foi possível abrir o corte."); }
  }

  async function prepare() {
    const abort = new AbortController(); controller.current = abort;
    setProgress(0); setResult(null); setError(null);
    try {
      const output = await renderAndSaveR2Clip({ clip, channel, style, watermark, watermarkImage, sourceUrl, signal: abort.signal, onProgress: setProgress }, store.projects.find((project) => project.id === store.projectId), multipart);
      if (!abort.signal.aborted) setResult(output);
    } catch (e) {
      if (!abort.signal.aborted) setError(e instanceof Error ? e.message : "Não foi possível exportar o vídeo.");
    } finally { if (controller.current === abort) { controller.current = null; setProgress(null); } }
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast.success("Copiado para postagem"); }
    catch { toast.error("Não foi possível copiar. Baixe o arquivo de texto."); }
  }

  function textDownload(text: string, name: string) {
    void deliverFile(new Blob([text], { type: "text/plain;charset=utf-8" }), `${fileStem(clip.title)}-${name}.txt`).catch(() => toast.error("Não foi possível baixar o texto."));
  }

  return (
    <section className="mt-5 border-t border-edge pt-4 space-y-3" aria-label="Downloads do clipe">
      <h2 className="text-[14px] font-semibold flex gap-2 items-center"><Download className="w-4 h-4 text-cyan" /> Downloads · 9:16</h2>
      {savedKey && <div className="space-y-2"><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void savedCut(true)}><Download />Baixar corte salvo</Button><Button variant="ghost" onClick={() => void savedCut(false)}>Ver corte salvo</Button></div>{savedUrl && <video src={savedUrl} controls playsInline aria-label="Corte finalizado salvo no R2" className="w-full max-h-80 rounded-lg" />}</div>}
      <p className="text-[12px] text-muted-foreground">{sourceUrl ? `Vídeo original · ${VIDEO_WIDTH} × ${VIDEO_HEIGHT} · áudio original` : project?.original_deleted_at ? "Original excluído. Corte finalizado preservado." : "Vídeo original indisponível. Reabra o projeto para exportar."}</p>
      {progress !== null ? (
        <div>
          <div className="flex items-center gap-2 text-[13px]" role="status"><Loader2 className="w-4 h-4 animate-spin" /><span className="flex-1">Exportando {progress}%</span><Button variant="ghost" size="icon" title="Cancelar exportação" aria-label="Cancelar exportação" onClick={() => controller.current?.abort()}><X /></Button></div>
          <progress className="w-full accent-cyan" value={progress} max={100} aria-label="Progresso da exportação" />
          <p className="text-[11px] text-muted-foreground">Mantenha a aba aberta durante a exportação.</p>
        </div>
      ) : result ? (
        <div className="flex flex-wrap gap-2 items-center">
          <Button onClick={() => void deliverFile(result.blob, `${fileStem(clip.title)}-9x16.${result.extension}`).catch(() => toast.error("Não foi possível baixar o vídeo."))} className="bg-vice text-ink"><Download /> Baixar vídeo ({result.extension.toUpperCase()})</Button>
          <Button variant="ghost" onClick={prepare} title="Exportar novamente" aria-label="Exportar novamente" size="icon"><Loader2 /></Button>
        </div>
      ) : <Button variant="outline" disabled={!sourceUrl} onClick={prepare} className="w-full whitespace-normal h-auto min-h-10"><Download /> Preparar vídeo 9:16</Button>}
      {error && <p role="alert" className="text-destructive text-[12px]">{error}</p>}
      <div className="space-y-1">
        {([["Título", clip.title], ["Legenda", clip.caption], ["Hashtags", clip.hashtags]] as const).map(([label, text]) => (
          <div key={label} className="flex items-center justify-between gap-2 text-[12px]"><span>{label}</span><div className="flex gap-1"><Button variant="ghost" size="icon" title={`Copiar ${label.toLowerCase()}`} aria-label={`Copiar ${label.toLowerCase()}`} onClick={() => void copy(text)}><Copy /></Button><Button variant="ghost" size="icon" title={`Baixar ${label.toLowerCase()}`} aria-label={`Baixar ${label.toLowerCase()}`} onClick={() => textDownload(text, label.toLowerCase())}><Download /></Button></div></div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => void copy(postText(clip))}><Copy /> Copiar postagem</Button><Button variant="outline" size="sm" onClick={() => textDownload(postText(clip), "postagem")}><FileText /> Baixar postagem (.txt)</Button></div>
    </section>
  );
}