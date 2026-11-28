import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { FileText, Film, Loader2, X, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { analyzeProject, saveProjectCues, useStore } from "@/lib/clipadas-store";
import { fmtTime } from "@/lib/clipadas";
import { hasTranscript, parseTranscript } from "@/lib/transcript";

/** Opened project that has no clips yet: shows the saved video and lets the owner attach a real SRT/VTT, then analyze. */
export function ProjectAwaitingClips() {
  const store = useStore();
  const input = useRef<HTMLInputElement>(null), abort = useRef<AbortController | null>(null);
  const [step, setStep] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
  const projectId = store.projectId, duration = store.sourceDuration ?? 0, ready = hasTranscript(store.cues);

  async function importCaptions(file: File | undefined) {
    if (!file || !projectId) return;
    setError(null); setNotice(null); setStep("Validando e salvando a transcrição");
    try {
      if (!/\.(srt|vtt)$/i.test(file.name)) throw new Error("Envie uma transcrição SRT ou VTT.");
      const cues = parseTranscript(await file.text(), duration);
      await saveProjectCues(projectId, cues);
      setNotice(`${cues.length} legendas salvas neste projeto. A análise por IA está liberada.`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Transcrição inválida."); }
    finally { setStep(null); }
  }
  async function analyze() {
    if (!projectId) return;
    setError(null); setNotice(null);
    const controller = new AbortController(); abort.current = controller;
    try {
      if (!ready) {
        if (!store.sourceUrl) throw new Error("O vídeo salvo ainda não carregou. Aguarde e tente de novo.");
        const { transcribeVideo } = await import("@/lib/asr/transcribe");
        const blob = await (await fetch(store.sourceUrl)).blob();
        const { cues } = await transcribeVideo(blob, duration, setStep, controller.signal);
        setStep("Salvando a transcrição no projeto"); await saveProjectCues(projectId, cues);
      }
      setStep("Analisando a transcrição com IA");
      const clips = await analyzeProject(projectId, controller.signal, setStep);
      if (!clips.length) setNotice("A análise não identificou um momento adequado nesta transcrição. Nenhum corte fictício foi criado.");
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Não foi possível analisar este vídeo."); }
    finally { abort.current = null; setStep(null); }
  }

  if (!projectId) return (
    <div className="text-center max-w-sm">
      <div className="font-display text-[22px] font-semibold">Nenhum clipe ainda</div>
      <p className="text-muted-foreground mt-2 text-[14px]">Envie um vídeo para começar. A transcrição SRT/VTT é opcional no envio.</p>
      <Link to="/" className="inline-flex mt-6 px-6 h-12 items-center rounded-full bg-vice text-ink font-semibold glow-pink">Enviar vídeo</Link>
    </div>
  );
  return (
    <div className="w-full max-w-[640px] rounded-[18px] bg-panel border border-edge p-5 md:p-6 space-y-5">
      <div className="flex items-center gap-3"><Film className="w-6 h-6 text-cyan shrink-0" /><div className="min-w-0 flex-1"><p className="font-semibold text-sm break-all">{store.sourceName}</p><p className="text-[12px] text-muted-foreground">{fmtTime(duration)} · vídeo salvo no armazenamento privado</p></div></div>
      {store.sourceUrl ? <video src={store.sourceUrl} controls playsInline aria-label="Vídeo salvo do projeto" className="w-full max-h-[360px] rounded-lg bg-background" /> : <p className="text-sm text-muted-foreground">Carregando o vídeo salvo…</p>}
      <section className="upload-panel p-4 space-y-3">
        <div className="flex gap-3 items-center"><FileText className="w-6 h-6 text-pink shrink-0" /><div className="min-w-0 flex-1"><p className="font-semibold text-sm">Transcrição com horários</p><p className="text-[12px] text-muted-foreground">{ready ? `${store.cues.length} legendas salvas neste projeto` : "Sem legenda: será transcrita automaticamente no seu computador (até 5 min)."}</p></div>{ready && <Check className="text-cyan w-5 h-5" />}</div>
        <input ref={input} type="file" accept=".srt,.vtt" aria-label="Importar transcrição SRT ou VTT" className="hidden" onChange={(e) => { void importCaptions(e.target.files?.[0]); e.target.value = ""; }} />
        <Button variant="outline" disabled={!!step} onClick={() => input.current?.click()} className="w-full"><FileText />{ready ? "Trocar transcrição" : "Importar SRT/VTT"}</Button>
      </section>
      {notice && <p role="status" className="text-pink text-sm">{notice}</p>}
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      {step ? <div className="flex gap-3 items-center" role="status"><Loader2 className="w-5 h-5 text-cyan animate-spin shrink-0" /><span className="flex-1 text-sm">{step}</span>{(step.startsWith("Analisando") || step.startsWith("Transcrevendo") || step.startsWith("Baixando")) && <Button variant="ghost" size="icon" title="Cancelar análise" aria-label="Cancelar análise" onClick={() => abort.current?.abort()}><X /></Button>}</div>
        : <Button variant="vice" onClick={() => void analyze()} className="w-full h-14 rounded-full text-[15px] whitespace-normal"><Film />Analisar e encontrar cortes</Button>}
    </div>
  );
}
