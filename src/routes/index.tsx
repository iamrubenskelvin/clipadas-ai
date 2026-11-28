import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { Film, FileText, Upload, Youtube, Link2, Check, Loader2, ArrowRight, X, CalendarDays } from "lucide-react";
import { Brand } from "@/components/clipadas/Brand";
import { AccountButton, useAuth } from "@/components/clipadas/Auth";
import { Button } from "@/components/ui/button";
import { R2StorageButton, useR2Status } from "@/components/clipadas/R2Storage";
import { r2UploadWarning } from "@/lib/r2";
import { r2Multipart } from "@/lib/r2-multipart.functions";
import { assertSameUpload, pendingUploadKey, readPendingUpload, type PendingR2Upload } from "@/lib/r2-multipart";
import { R2UploadRecovery } from "@/components/clipadas/R2UploadRecovery";
import { parseTranscript, type TranscriptCue } from "@/lib/transcript";
import { fmtTime } from "@/lib/clipadas";
import { uploadProject, useStore, openProject, loadProjects } from "@/lib/clipadas-store";
import { enqueueJob } from "@/lib/processing.functions";
import { ProcessingJobs } from "@/components/clipadas/ProcessingJobs";
import { inspectYouTube } from "@/lib/youtube.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({ head: () => ({ meta: [
  { title: "CLIPADAS.AI — Upload e análise de cortes reais" },
  { name: "description", content: "Envie um vídeo autorizado (transcrição SRT/VTT opcional) para encontrar cortes reais e exportar em 9:16." },
  { property: "og:title", content: "CLIPADAS.AI — Cortes de vídeos reais" },
  { property: "og:description", content: "Vídeo original, transcrição temporal, análise com IA e editor vertical." },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
] }), component: Ingest });

export function Ingest() {
  const store = useStore(), { user } = useAuth(), navigate = useNavigate(), inspect = useServerFn(inspectYouTube), r2 = useR2Status(), multipart = useServerFn(r2Multipart), enqueue = useServerFn(enqueueJob);
  const r2Warning = user ? (r2.isLoading ? "Verificando seu armazenamento R2." : r2.error ? "Não foi possível verificar seu R2. Abra o R2 e atualize o espaço." : r2UploadWarning(r2.data)) : null;
  const [tab, setTab] = useState<"upload" | "youtube">("upload");
  const [file, setFile] = useState<File | null>(null), [duration, setDuration] = useState(0), [preview, setPreview] = useState<string>();
  const [captions, setCaptions] = useState<TranscriptCue[]>([]), [captionName, setCaptionName] = useState("");
  const [channel, setChannel] = useState(""), [authorized, setAuthorized] = useState(false), [url, setUrl] = useState("");
  const [notice, setNotice] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [step, setStep] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<Awaited<ReturnType<typeof inspectYouTube>> | null>(null);
  const [pendingUpload, setPendingUpload] = useState<PendingR2Upload | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ sent: number; total: number } | null>(null);
  const [youtubeDuration, setYoutubeDuration] = useState(120);
  const youtubeRequest = useRef<string | null>(null);
  const videoInput = useRef<HTMLInputElement>(null), subtitleInput = useRef<HTMLInputElement>(null), abort = useRef<AbortController | null>(null), uploaded = useRef<string | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { setPendingUpload(user ? readPendingUpload(user.id) : null); }, [user?.id]);
  async function cancelPendingUpload() {
    if (!user || !pendingUpload) return;
    setError(null); setStep("Cancelando envio R2");
    try {
      await multipart({ data: pendingUpload.complete ? { action: "delete_object", key: pendingUpload.key } : { action: "abort_multipart", key: pendingUpload.key, uploadId: pendingUpload.uploadId } });
      localStorage.removeItem(pendingUploadKey(user.id)); setPendingUpload(null); await r2.refetch();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Não foi possível cancelar. Tente novamente."); }
    finally { setStep(null); }
  }
  async function selectVideo(selected: File | undefined) {
    if (!selected) return;
    setError(null); setNotice(null); setStep("Validando vídeo"); uploaded.current = null;
    const localUrl = URL.createObjectURL(selected), video = document.createElement("video");
    try {
      if (pendingUpload) assertSameUpload(selected, pendingUpload);
      const seconds = await new Promise<number>((resolve, reject) => { video.onloadedmetadata = () => resolve(video.duration); video.onerror = () => reject(new Error("Formato não compatível. Envie um vídeo MP4 ou WebM reproduzível.")); video.src = localUrl; });
      if (!Number.isFinite(seconds) || seconds < 5) throw new Error("Escolha um vídeo com pelo menos 5 segundos.");
      if (seconds > 54000) throw new Error("Envie uma live de até 15 horas.");
      setFile(selected); setDuration(seconds); setPreview(localUrl); setCaptions([]); setCaptionName("");
    } catch (failure) { URL.revokeObjectURL(localUrl); setError(failure instanceof Error ? failure.message : "Não foi possível abrir o vídeo."); }
    finally { video.removeAttribute("src"); video.load(); setStep(null); }
  }
  async function selectCaptions(selected: File | undefined) {
    if (!selected) return;
    setError(null); setNotice(null); setCaptions([]); setCaptionName("");
    try { if (!/\.(srt|vtt)$/i.test(selected.name)) throw new Error("Envie uma transcrição SRT ou VTT."); const cues = parseTranscript(await selected.text(), duration); setCaptions(cues); setCaptionName(selected.name); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Transcrição inválida."); }
  }
  async function start() {
    setError(null);
    if (!user) { setError("Entre na sua conta para salvar e analisar o vídeo."); return; }
    setNotice(null);
    if (tab === "youtube") {
      if (!url.trim() || !channel.trim() || !authorized) { setError("Informe link, canal e autorização."); return; }
      setStep("Salvando live na fila");
      try {
        youtubeRequest.current ??= crypto.randomUUID();
        const result = await enqueue({ data: { source_type: "youtube_url", url, channel: channel.trim(), duration_seconds: Math.round(youtubeDuration * 60), authorized: true, request_id: youtubeRequest.current } });
        await loadProjects();
        const project = (await import("@/integrations/supabase/client")).supabase;
        const saved = await project.from("clipadas_projects").select("*").eq("id", result.project_id).single();
        if (saved.data) await openProject(saved.data);
        await navigate({ to: "/fila" });
      } catch (failure) { setError(failure instanceof Error ? failure.message : "Não foi possível salvar a live na fila."); }
      finally { setStep(null); }
      return;
    }
    if (!file || !channel.trim() || !authorized) { setError("Envie o vídeo, informe o canal e confirme sua autorização para usar o conteúdo."); return; }
    const controller = new AbortController(); abort.current = controller;
    try {
      setStep("Enviando vídeo para o R2 privado");
      const id = uploaded.current ?? await uploadProject(file, duration, captions, channel.trim().replace(/^@/, ""), setStep, { call: multipart, signal: controller.signal, onProgress: (sent, total) => { setUploadProgress({ sent, total }); setStep("Enviando vídeo para o R2 privado"); } });
      setUploadProgress(null); setPendingUpload(null); await r2.refetch();
      uploaded.current = id;
      setStep("Salvando na fila de processamento");
      await enqueue({ data: { source_type: "r2_upload", project_id: id } });
      await navigate({ to: "/fila" });
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Não foi possível analisar este vídeo."); }
    finally { abort.current = null; setStep(null); setUploadProgress(null); setPendingUpload(readPendingUpload(user.id)); void r2.refetch(); }
  }
  async function consult() { setError(null); setMetadata(null); setStep("Consultando informações públicas do YouTube"); try { setMetadata(await inspect({ data: { url } })); } catch (failure) { setError(failure instanceof Error ? failure.message : "Não foi possível consultar o link."); } finally { setStep(null); } }
  return <div className="min-h-screen flex flex-col"><header className="flex items-center gap-2 px-4 md:px-8 h-16 border-b border-edge"><Brand /><div className="ml-auto flex gap-1"><Button variant="ghost" size="icon" asChild title="Calendário" aria-label="Calendário"><Link to="/calendario"><CalendarDays /></Link></Button>{user && <Button variant="secondary" size="sm" asChild><Link to="/fila">Fila</Link></Button>}<R2StorageButton /><AccountButton /></div></header>
    <main className="flex-1 flex items-start md:items-center justify-center px-5 py-8"><div className="w-full max-w-[640px]">
      <h1 className="font-display text-[30px] md:text-[38px] font-bold leading-tight">CLIPADAS.AI<br /><span className="bg-vice bg-clip-text text-transparent">Seu vídeo. Cortes reais.</span></h1>
      <p className="text-muted-foreground mt-3 text-[15px]">Encontre os melhores momentos da sua gravação e revise cada corte antes de exportar.</p>
      <div className="mt-8 rounded-[18px] bg-panel border border-edge p-5 md:p-6 space-y-5">
        <div className="grid grid-cols-2 gap-3">{([["upload", "Enviar vídeo", Upload], ["youtube", "YouTube", Youtube]] as const).map(([id, label, Icon]) => <Button key={id} variant="ghost" disabled={!!step} aria-pressed={tab === id} onClick={() => setTab(id)} className={cn("h-14 rounded-[14px] border", tab === id ? "border-cyan text-cyan bg-secondary" : "border-edge text-muted-foreground")}><Icon />{label}</Button>)}</div>
        {pendingUpload && !step && <R2UploadRecovery pending={pendingUpload} busy={!!step} onSelect={() => videoInput.current?.click()} onCancel={() => void cancelPendingUpload()} />}
        {tab === "youtube" && <section className="space-y-3"><label className="block text-[12px] text-muted-foreground">Link do vídeo gravado<div className="flex items-center gap-2 border border-edge rounded-[14px] bg-background px-3 h-12 mt-2"><Link2 className="w-4 h-4" /><input aria-label="Link do YouTube" value={url} onChange={(e) => { setUrl(e.target.value); setMetadata(null); youtubeRequest.current = null; }} className="w-full min-w-0 outline-none bg-transparent text-foreground" placeholder="https://www.youtube.com/watch?v=…" /></div></label><label className="block text-xs text-muted-foreground">Duração da live (minutos)<input type="number" aria-label="Duração da live em minutos" min={1} max={900} value={youtubeDuration} onChange={(e) => setYoutubeDuration(Number(e.target.value))} className="block mt-2 w-full h-11 border border-edge bg-background rounded-lg px-3 text-foreground" /></label><Button variant="outline" onClick={() => void consult()} disabled={!!step || !url.trim()}><Youtube />Consultar vídeo</Button>{metadata && <div className="space-y-2 text-sm">{metadata.title && <p className="font-semibold">{metadata.title}</p>}{metadata.author && <p className="text-muted-foreground">{metadata.author}</p>}{metadata.warning && <p className="text-muted-foreground">{metadata.warning}</p>}</div>}</section>}
        {tab === "upload" && <><section className="upload-panel p-4 space-y-3"><div className="flex items-center gap-3"><Film className="w-6 h-6 text-cyan" /><div className="min-w-0 flex-1"><p className="font-semibold text-sm break-all">{file ? file.name : "Vídeo original"}</p><p className="text-[12px] text-muted-foreground">{file ? `${fmtTime(duration)} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "MP4 ou WebM · cópia autorizada"}</p></div>{file && <Check className="text-cyan w-5 h-5 shrink-0" />}</div><input ref={videoInput} type="file" accept="video/*" aria-label="Enviar vídeo original" className="hidden" onChange={(e) => { void selectVideo(e.target.files?.[0]); e.target.value = ""; }} /><Button variant="outline" disabled={!!step} onClick={() => videoInput.current?.click()} className="w-full"><Upload />{file ? "Trocar vídeo" : "Selecionar vídeo"}</Button>{preview && <video src={preview} controls playsInline className="w-full max-h-40 rounded-lg" />}</section>
        <section className="upload-panel p-4 space-y-3"><div className="flex gap-3 items-center"><FileText className="w-6 h-6 text-pink" /><div className="min-w-0 flex-1"><p className="font-semibold text-sm break-all">{captionName || "Transcrição com horários (opcional)"}</p><p className="text-[12px] text-muted-foreground">{captions.length ? `${captions.length} legendas validadas` : "Opcional · SRT ou VTT correspondente ao vídeo"}</p></div>{captions.length > 0 && <Check className="text-cyan w-5 h-5" />}</div><input ref={subtitleInput} type="file" accept=".srt,.vtt" aria-label="Enviar transcrição SRT ou VTT" className="hidden" onChange={(e) => { void selectCaptions(e.target.files?.[0]); e.target.value = ""; }} /><Button variant="outline" disabled={!file || !!step} onClick={() => subtitleInput.current?.click()} className="w-full"><FileText />{captionName ? "Trocar transcrição" : "Selecionar SRT/VTT"}</Button></section></>}
        <label className="block text-[12px] text-muted-foreground">Canal na marca d’água<input aria-label="Nome do canal" value={channel} onChange={(e) => { setChannel(e.target.value.replace(/^@/, "")); uploaded.current = null; }} disabled={!!step} placeholder="@seucanal" className="mt-2 w-full h-12 border border-edge rounded-[14px] bg-background px-4 text-foreground text-[15px] outline-none" /></label>
        <label className="flex items-start gap-3 text-[12px] text-muted-foreground"><input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} disabled={!!step} className="mt-0.5" aria-label="Tenho autorização para usar o vídeo e a transcrição" />Tenho autorização para usar este vídeo e sua transcrição.</label>
        {r2Warning && !pendingUpload && tab === "upload" && <p role="alert" className="upload-panel p-3 text-pink text-sm">{r2Warning}</p>}
        {uploadProgress && <div role="status" className="space-y-1 text-sm"><p>{Math.min(100, Math.floor(uploadProgress.sent / uploadProgress.total * 100))}% · {(uploadProgress.sent / 1024 / 1024).toFixed(1)} de {(uploadProgress.total / 1024 / 1024).toFixed(1)} MB</p><progress className="w-full accent-cyan" aria-label="Progresso do envio R2" value={uploadProgress.sent} max={uploadProgress.total} /></div>}
        {notice && <p role="status" className="text-pink text-sm">{notice}</p>}{error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        {step ? <div className="flex gap-3 items-center" role="status"><Loader2 className="w-5 h-5 text-cyan animate-spin shrink-0" /><span className="flex-1 text-sm">{step}</span>{step.startsWith("Enviando") && <Button variant="ghost" size="icon" title="Cancelar envio R2" aria-label="Cancelar envio R2" onClick={() => abort.current?.abort()}><X /></Button>}</div> : <>{!user && <div className="flex items-center justify-between gap-3"><p className="text-[12px] text-muted-foreground">Entre para salvar seus arquivos privados.</p><AccountButton /></div>}<Button variant="vice" onClick={() => void start()} disabled={!user || !channel.trim() || !authorized || (tab === "upload" ? (!uploaded.current && !pendingUpload && !!r2Warning) || !file : !url.trim() || youtubeDuration < 1 || youtubeDuration > 900)} className="w-full h-14 rounded-full text-[15px] whitespace-normal"><Film />Enviar para processamento<ArrowRight /></Button></>}
      </div>
      {user && <div className="mt-6"><ProcessingJobs /></div>}
      {store.projects.length > 0 && <section className="mt-6"><h2 className="font-display font-semibold">Seus vídeos</h2><div className="mt-3 space-y-2">{store.projects.map((project) => <Button key={project.id} variant="ghost" className="w-full h-auto min-h-12 justify-between text-left border border-edge whitespace-normal" onClick={() => void openProject(project).then(() => navigate({ to: "/fila" })).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : "Não foi possível abrir o projeto."))}><span className="min-w-0 break-all">{project.video_name}</span><ArrowRight className="shrink-0" /></Button>)}</div></section>}
    </div></main>
  </div>;
}
