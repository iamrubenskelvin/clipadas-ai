import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CaptionStyle } from "@/lib/caption-style";
import type { WatermarkStyle } from "@/lib/watermark-style";
import { toast } from "sonner";
import { Trash2, Plus, CalendarClock, Undo2, Film, CalendarDays, Upload } from "lucide-react";
import { Brand } from "@/components/clipadas/Brand";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ClipPlayer } from "@/components/clipadas/ClipPlayer";
import { hasUntimedProfanity } from "@/lib/profanity";
import { ClipTrim } from "@/components/clipadas/ClipTrim";
import { ClipDownloads } from "@/components/clipadas/ClipDownloads";
import { BatchDownloads } from "@/components/clipadas/BatchDownloads";
import {
  DAY_SHORT, fmtTime, formatSlot,
  upcomingSlots, localDateTime, parseLocalSlot, scheduleError, type Clip, type ClipStatus, type Social,
} from "@/lib/clipadas";
import { setState, updateClip, useStore, queueSave, clipCaptionStyle, clipWatermarkStyle } from "@/lib/clipadas-store";
import { CaptionPositionPanel } from "@/components/clipadas/CaptionPositionPanel";
import { WatermarkPanel } from "@/components/clipadas/WatermarkPanel";
import { useWatermarkImage } from "@/hooks/use-watermark-image";
import { CaptionStylePanel } from "@/components/clipadas/CaptionStylePanel";
import { editCueText } from "@/lib/transcript";
import { cn } from "@/lib/utils";
import { AccountButton } from "@/components/clipadas/Auth";
import { ProjectAwaitingClips } from "@/components/clipadas/ProjectAwaitingClips";
import { OriginalStorage } from "@/components/clipadas/OriginalStorage";
import { ProcessingJobs } from "@/components/clipadas/ProcessingJobs";
import { R2StorageButton } from "@/components/clipadas/R2Storage";
import { Switch } from "@/components/ui/switch";

export const Route = createFileRoute("/fila")({
  head: () => ({
    meta: [
      { title: "Fila de revisão — Clipadas.AI" },
      { name: "description", content: "Ajuste cortes com precisão e baixe vídeos verticais com marca d’água, legendas e textos para postagem." },
      { property: "og:title", content: "Fila de revisão — Clipadas.AI" },
      { property: "og:description", content: "Revise tempos, legendas e marca d’água e exporte seus clipes em formato vertical 9:16." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Fila,
});

const SOCIALS: { id: Social; label: string }[] = [
  { id: "tiktok", label: "TikTok" },
  { id: "reels", label: "Instagram Reels" },
  { id: "shorts", label: "YouTube Shorts" },
];

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(i);
  }, []);
  return now;
}

function Fila() {
  const store = useStore();
  const now = useNow();
  const [tab, setTab] = useState<ClipStatus>("pending");
  const [openId, setOpenId] = useState<string | null>(null);
  const channel = store.session?.channel ?? "CanalOficial";

  const by = (s: ClipStatus) => store.clips.filter((c) => c.status === s);
  const pending = by("pending");
  const scheduled = by("scheduled").sort((a, b) => (a.slot ?? "").localeCompare(b.slot ?? ""));
  const published = by("published");
  const list = tab === "pending" ? pending : tab === "scheduled" ? scheduled : published;
  const open = list.find((c) => c.id === openId) ?? list[0];
  const takenSlots = store.clips.filter((c) => c.status !== "pending").map((c) => c.slot);
  const todayStr = now.toDateString();
  const scheduledToday = scheduled.filter((c) => c.slot && new Date(c.slot).toDateString() === todayStr).length;

  // suggested slot for the open pending clip
  const suggested = open && open.status === "pending" ? open.slot : null;

  function approve(clip: Clip, slot: string | null) {
    const error = scheduleError(slot, clip.socials, new Date(), takenSlots);
    if (error) { toast.error(error); return; }
    updateClip(clip.id, { status: "scheduled", slot });
    setOpenId(null);
    toast.success(`Salvo na agenda local para ${formatSlot(slot ?? "", now)} · sem postagem automática`, {
      action: { label: "Desfazer", onClick: () => updateClip(clip.id, { status: "pending", slot: null }) },
    });
  }

  function approveAll() {
    const taken = [...takenSlots];
    const current = new Date();
    for (const clip of pending) {
      const error = scheduleError(clip.slot, clip.socials, current, taken);
      if (error) { toast.error(`Revise "${clip.title}": ${error}`); return; }
      taken.push(clip.slot);
    }
    let n = 0;
    setState((s) => ({
      ...s,
      clips: s.clips.map((c) => {
        if (c.status !== "pending") return c;
        n++;
        return { ...c, status: "scheduled" };
      }),
    }));
    queueSave();
    toast.success(n ? `${n} clipes salvos na agenda local · sem postagem automática` : "Nenhum clipe pendente para agendar");
  }

  function remove(clip: Clip) {
    const snapshot = store.clips;
    setState((s) => ({ ...s, clips: s.clips.filter((c) => c.id !== clip.id) }));
    queueSave();
    toast("Clipe excluído", { action: { label: "Desfazer", onClick: () => setState((s) => ({ ...s, clips: snapshot })) } });
  }

  if (store.clips.length === 0) {
    return (
      <Shell>
        <OriginalStorage />
        <div className="px-4 md:px-8 py-4"><ProcessingJobs {...(store.projectId ? { projectId: store.projectId } : {})} /></div>
        <div className="flex-1 flex items-center justify-center p-6">
          <ProjectAwaitingClips />
        </div>
      </Shell>
    );
  }

  return (
    <Shell
      right={
        <div className="ml-auto flex items-center gap-4 md:gap-8 text-[13px]">
          <div className="hidden sm:block"><span className="font-display text-[20px] font-bold">{pending.length}</span> <span className="text-muted-foreground">cortes prontos</span></div>
          <div className="hidden sm:block"><span className="font-display text-[20px] font-bold">{scheduledToday}</span> <span className="text-muted-foreground">agendados hoje</span></div>
          <span className="text-cyan text-[12px]">Vídeo original</span>
        </div>
      }
    >
      <OriginalStorage />
      <div className="px-4 md:px-8"><ProcessingJobs {...(store.projectId ? { projectId: store.projectId } : {})} /></div>
      <div className="px-4 md:px-8 py-3 border-b border-edge flex flex-wrap items-center gap-3">
        <p className="text-[13px] text-muted-foreground flex-1 min-w-[220px]">Agenda local · nenhuma conta conectada. Nada é enviado às redes, mesmo depois do horário escolhido.</p>
        <AccountStatus />
      </div>
      <nav className="flex items-center gap-2 px-4 md:px-8 pt-5 text-[13px] overflow-x-auto">
        {([["pending", "Pendentes", pending.length], ["scheduled", "Agendados", scheduled.length], ["published", "Publicados", published.length]] as const).map(([id, label, n]) => (
          <Button variant="ghost" key={id} onClick={() => { setTab(id); setOpenId(null); }} className={cn("px-4 py-2 rounded-full whitespace-nowrap", tab === id ? "bg-foreground/10 font-semibold" : "text-muted-foreground hover:text-foreground")}>
            {label} <span className={tab === id ? "text-cyan" : ""}>{n}</span>
          </Button>
        ))}
        <Link to="/" className="ml-auto flex items-center gap-1.5 px-4 py-2 rounded-full border border-edge text-muted-foreground hover:text-foreground whitespace-nowrap">
          <Plus className="w-4 h-4" /> Novo vídeo
        </Link>
      </nav>

      {store.error && <p role="alert" className="px-5 py-2 text-destructive text-sm">{store.error}</p>}
      <div className="px-5 pt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">{store.saving ? "Salvando alterações…" : "Alterações salvas"}</p><BatchDownloads /></div>
      <main className="grid lg:grid-cols-[1fr_360px] gap-6 px-4 md:px-8 py-5">
        <section className="space-y-3 min-w-0">
          {list.length === 0 ? (
            <div className="rounded-[18px] bg-panel border border-edge p-10 text-center">
              <div className="font-display text-[18px] font-semibold">
                {tab === "pending" ? "Tudo revisado 🎉" : tab === "scheduled" ? "Nada agendado ainda" : "Nenhum clipe publicado ainda"}
              </div>
              <p className="text-muted-foreground text-[14px] mt-2">
                {tab === "pending" ? "Analise outro vídeo para encontrar novos cortes." : tab === "scheduled" ? "Escolha data, hora e destinos de um clipe pendente." : "Nenhuma postagem foi confirmada pelas redes. Os horários da agenda não contam como publicação."}
              </p>
              {tab === "pending" && <Link to="/" className="inline-flex mt-5 px-5 h-11 items-center rounded-full bg-vice text-ink font-semibold">Enviar vídeo</Link>}
            </div>
          ) : (
            list.map((c) =>
              c.id === open?.id ? (
                <Editor
                  key={c.id}
                  clip={c}
                  channel={channel}
                  now={now}
                  slot={c.status === "pending" ? suggested : c.slot}
                  takenSlots={takenSlots}
                  onApprove={(slot) => approve(c, slot)}
                  onRemove={() => remove(c)}
                />
              ) : (
                <Button variant="ghost" key={c.id} onClick={() => setOpenId(c.id)} className="w-full rounded-[18px] bg-panel border border-edge p-3 flex items-center gap-4 text-left hover:border-muted-foreground transition">
                  <Film className="w-8 h-8 text-cyan shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-semibold text-[15px] truncate">{c.title}</div>
                    <div className="text-[11px] text-muted-foreground">{(c.end - c.start).toFixed(2)} s{c.relevance !== undefined && ` · Relevância ${c.relevance}/100`}</div>
                    {c.slot && c.status !== "pending" && <div className="text-[12px] text-muted-foreground">{formatSlot(c.slot, now)}</div>}
                  </div>
                  <span className="text-[12px] text-pink whitespace-nowrap">{fmtTime(c.start)} – {fmtTime(c.end)}</span>
                </Button>
              ),
            )
          )}
        </section>

        <Week now={now} clips={store.clips} suggested={suggested} onApproveAll={approveAll} pendingCount={pending.length} />
      </main>
    </Shell>
  );
}

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="flex items-center gap-2 md:gap-6 px-4 md:px-8 h-16 border-b border-edge">
        <Brand />
        <div className="hidden md:block h-6 w-px bg-edge" />
        <h1 className="hidden md:block font-display text-[20px] font-semibold">Fila de revisão</h1>
        {right}
        <div className="ml-auto flex gap-1"><Button asChild variant="ghost" size="icon" aria-label="Calendário" title="Calendário"><Link to="/calendario"><CalendarDays /></Link></Button><Button asChild variant="ghost" size="icon" aria-label="Enviar vídeo" title="Enviar vídeo"><Link to="/"><Upload /></Link></Button><R2StorageButton /><AccountButton /></div>
      </header>
      {children}
    </div>
  );
}

function Editor({ clip, channel, now, slot, takenSlots, onApprove, onRemove }: {
  clip: Clip; channel: string; now: Date; slot: string | null; takenSlots: (string | null)[];
  onApprove: (slot: string | null) => void; onRemove: () => void;
}) {
  const store = useStore();
  const [playhead, setPlayhead] = useState(clip.start);
  const [seek, setSeek] = useState<{ time: number; serial: number }>();
  const source = store.sourceUrl && store.sourceDuration ? { url: store.sourceUrl, duration: store.sourceDuration, name: store.sourceName } : undefined;
  const freeSlots = useMemo(() => {
    const taken = new Set(takenSlots.filter((s) => s && s !== clip.slot));
    return upcomingSlots(now, 7).filter((d) => d > now && !taken.has(d.toISOString())).map((d) => d.toISOString());
  }, [now, takenSlots, clip.slot]);
  const editable = clip.status !== "published";
  const mediaEditable = editable && !!source;
  const captionStyle = useMemo(() => clipCaptionStyle(clip, store.captionDefault), [clip.captionStyle, store.captionDefault]); // eslint-disable-line react-hooks/exhaustive-deps
  const watermarkStyle = useMemo(() => clipWatermarkStyle(clip, store.watermarkDefault), [clip.watermarkStyle, clip.watermark, store.watermarkDefault]); // eslint-disable-line react-hooks/exhaustive-deps
  const watermarkImage = useWatermarkImage(watermarkStyle.imagePath);
  const moveCaption = useCallback((next: CaptionStyle) => updateClip(clip.id, { captionStyle: next }), [clip.id]);
  const moveWatermark = useCallback((next: WatermarkStyle) => updateClip(clip.id, { watermarkStyle: next }), [clip.id]);
  const visibleCues = clip.captions.filter((cue) => cue.end > clip.start && cue.start < clip.end);
  const wordSynced = visibleCues.filter((cue) => cue.words?.length).length;
  const [slotInput, setSlotInput] = useState(() => slot ? localDateTime(slot) : "");
  const [slotError, setSlotError] = useState<string | null>(null);
  useEffect(() => { setSlotInput(slot ? localDateTime(slot) : ""); }, [slot]);

  function chooseSlot(value: string) {
    setSlotInput(value);
    const iso = parseLocalSlot(value);
    const error = value ? scheduleError(iso, ["shorts"], new Date(), takenSlots.filter((s) => s !== clip.slot)) : null;
    setSlotError(error);
    if (!error) updateClip(clip.id, { slot: iso });
  }

  function seekTo(time: number) {
    setPlayhead(time);
    setSeek((s) => ({ time, serial: (s?.serial ?? 0) + 1 }));
  }

  const toggleSocial = (s: Social) =>
    updateClip(clip.id, { socials: clip.socials.includes(s) ? clip.socials.filter((x) => x !== s) : [...clip.socials, s] });

  return (
    <article className="rounded-[18px] bg-panel border border-edge p-4 md:p-5 flex flex-col sm:flex-row gap-5 md:gap-6">
      <div className="w-full max-w-[250px] mx-auto sm:mx-0 sm:w-[220px] md:w-[250px] shrink-0">
        <ClipPlayer clip={clip} channel={channel} style={captionStyle} watermark={watermarkStyle} watermarkImage={watermarkImage.image} sourceUrl={source?.url} seek={seek} onTime={setPlayhead}
          onCaptionMove={mediaEditable ? moveCaption : undefined} onWatermarkMove={mediaEditable ? moveWatermark : undefined} />
        {source && <p className="mt-2 text-[11px] text-muted-foreground break-all">{source.name}</p>}
        {editable && <p className="mt-1 text-[11px] text-muted-foreground">Pause e arraste a legenda ou a marca-d'água no vídeo.</p>}
        <ClipTrim key={store.projectId ?? "no-source"} clip={clip} playhead={playhead} sourceDuration={source?.duration} disabled={!mediaEditable} onSeek={seekTo} onChange={(start, end) => updateClip(clip.id, { start, end, captions: store.cues.filter((cue) => cue.end > start && cue.start < end).map((cue) => clip.captions.find((edited) => edited.id === cue.id) ?? cue) })} />
      </div>

      <div className="flex-1 flex flex-col min-w-0">
        <span className="self-start px-3 py-1 rounded-full border border-pink/70 bg-pink/10 text-pink text-[12px] font-semibold glow-pink">
          {fmtTime(clip.start)} → {fmtTime(clip.end)} · {(clip.end - clip.start).toFixed(2)} s
        </span>
        <p className="text-[13px] text-muted-foreground mt-3">{clip.reason}</p>
        {clip.relevance !== undefined && <p className="text-xs text-cyan mt-2">Relevância editorial · {clip.relevance}/100</p>}
        <div className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground mt-5">Título IA</div>
        <textarea value={clip.title} disabled={!editable} rows={2} onChange={(e) => updateClip(clip.id, { title: e.target.value.toUpperCase() })}
          aria-label="Título" className="font-display text-[22px] md:text-[24px] font-semibold leading-tight mt-1 bg-transparent outline-none resize-none rounded-lg focus:bg-background/50" />
        <div className="mt-3 rounded-[14px] border border-cyan glow-cyan bg-background p-4">
          <textarea value={clip.caption} disabled={!editable} rows={2} onChange={(e) => updateClip(clip.id, { caption: e.target.value })}
            className="w-full bg-transparent outline-none resize-none text-[14px] leading-relaxed" aria-label="Legenda" />
          <input value={clip.hashtags} disabled={!editable} onChange={(e) => updateClip(clip.id, { hashtags: e.target.value })}
            className="w-full bg-transparent outline-none text-cyan text-[14px] mt-1" aria-label="Hashtags" />
        </div>
        <section aria-label="Legendas no vídeo" className="mt-3 space-y-2">
          <h2 className="text-[12px] text-muted-foreground">Legendas no vídeo · tempos da transcrição</h2>
          <p className="text-[11px] text-muted-foreground">{wordSynced === visibleCues.length && visibleCues.length ? "Uma palavra por vez · horários reais de cada palavra" : wordSynced ? `${wordSynced} de ${visibleCues.length} falas com horário por palavra · as demais aparecem como frase inteira` : "Sem horário por palavra (legenda importada) · cada fala aparece como frase inteira"}</p>
          {visibleCues.map((cue) => <label key={cue.id} className="block text-[11px] text-muted-foreground">{fmtTime(cue.start)} — {fmtTime(cue.end)} · {cue.words?.length ? "palavra por palavra" : "frase inteira"}<textarea aria-label={`Legenda ${cue.id}`} value={cue.text} disabled={!editable} rows={2} onChange={(e) => updateClip(clip.id, { captions: clip.captions.map((item) => item.id === cue.id ? editCueText(item, e.target.value) : item) })} className="mt-1 w-full p-3 bg-background border border-edge rounded-lg text-foreground text-[13px] resize-y" /></label>)}
        </section>
        <section aria-label="Censura" className="mt-3 rounded-lg border border-edge p-3">
          <label className="flex items-center gap-2 text-[13px] font-semibold"><Switch aria-label="Censurar palavrões" checked={clip.censor === true} disabled={!mediaEditable} onCheckedChange={(checked) => updateClip(clip.id, { censor: checked })} />Censurar palavrões</label>
          {clip.censor === true && hasUntimedProfanity(clip.captions, clip.start, clip.end) && <p className="mt-1 text-[11px] text-muted-foreground">Algumas falas não têm horário por palavra (legenda importada): nelas o palavrão é só mascarado, o áudio não é silenciado.</p>}
        </section>
        <CaptionStylePanel style={captionStyle} disabled={!mediaEditable} onChange={(next) => updateClip(clip.id, { captionStyle: next })} />
        <CaptionPositionPanel style={captionStyle} fallback={store.captionDefault} disabled={!mediaEditable} onChange={moveCaption} />
        <WatermarkPanel style={watermarkStyle} image={watermarkImage.image} imageError={watermarkImage.error} onRetryImage={watermarkImage.retry} channel={channel} disabled={!mediaEditable} onChange={moveWatermark} />
        <ClipDownloads clip={clip} channel={channel} style={captionStyle} watermark={watermarkStyle} watermarkImage={watermarkImage.image} sourceUrl={source?.url} />
        <div className="text-[12px] text-muted-foreground mt-4 mb-2">Destinos pretendidos · contas não conectadas</div>
        <div className="flex flex-wrap items-center gap-2">
          {SOCIALS.map((s) => (
            <Button variant="ghost" aria-pressed={clip.socials.includes(s.id)} key={s.id} disabled={!editable} onClick={() => toggleSocial(s.id)}
              className={cn("h-auto px-3 py-1.5 rounded-full text-[12px] border transition", clip.socials.includes(s.id) ? "bg-secondary border-transparent text-foreground" : "border-edge text-muted-foreground line-through")}>
              {s.label}
            </Button>
          ))}
        </div>
        <div className="mt-4">
          {editable ? (
            <>
              <label className="block text-[12px] text-muted-foreground">
                Data e horário da postagem
                <input type="datetime-local" aria-label="Data e horário da postagem" aria-invalid={!!slotError} value={slotInput} onChange={(e) => chooseSlot(e.target.value)} className="mt-2 w-full min-w-0 h-11 px-3 rounded-lg border border-edge bg-background text-foreground outline-none focus:border-cyan" />
              </label>
              {slotError && <p role="alert" className="text-destructive text-[12px] mt-2">{slotError}</p>}
              <p className="text-[11px] text-muted-foreground mt-2">Horário local do dispositivo · escolha qualquer horário futuro.</p>
              <label className="mt-3 block text-[12px] text-muted-foreground">
                Sugestões dos seus horários frequentes
                <select aria-label="Sugestões de horários" value="" onChange={(e) => chooseSlot(localDateTime(e.target.value))} className="mt-2 w-full min-w-0 h-10 px-3 rounded-lg border border-edge bg-background text-foreground">
                  <option value="">Escolher uma sugestão (opcional)</option>
                  {freeSlots.map((s) => <option key={s} value={s}>{formatSlot(s, now)}</option>)}
                </select>
              </label>
              {clip.status === "scheduled" && <p className="text-[12px] text-pink mt-3">{clip.slot && new Date(clip.slot) <= now ? "Horário vencido · não publicado. Escolha uma nova data." : "Reservado na agenda local · postagem não ativada."}</p>}
            </>
          ) : (
            <span className="ml-auto px-3 py-1.5 rounded-full border border-edge text-[12px]">{clip.slot && `Publicado ${formatSlot(clip.slot, now).toLowerCase()}`}</span>
          )}
        </div>

        <div className="flex-1 min-h-6" />
        {clip.status === "pending" && (
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onRemove} className="h-10 px-4 rounded-full border border-edge text-[13px] flex items-center gap-2 text-muted-foreground hover:text-destructive hover:border-destructive">
                <Trash2 className="w-4 h-4" /> Excluir
              </Button>
            </div>
            <Button disabled={!!slotError} onClick={() => onApprove(slot)} className="h-12 rounded-full bg-vice text-ink font-semibold text-[15px] glow-pink">Salvar na agenda local</Button>
          </div>
        )}
        {clip.status === "scheduled" && (
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => updateClip(clip.id, { status: "pending", slot: null })} className="flex-1 h-11 rounded-full border border-edge text-[13px] flex items-center justify-center gap-2 hover:border-pink">
              <Undo2 className="w-4 h-4" /> Voltar para pendentes
            </Button>
            <Button variant="ghost" onClick={onRemove} className="h-11 px-4 rounded-full border border-edge text-[13px] flex items-center gap-2 text-muted-foreground hover:text-destructive"><Trash2 className="w-4 h-4" /> Excluir</Button>
          </div>
        )}
      </div>
    </article>
  );
}

function Week({ now, clips, suggested, onApproveAll, pendingCount }: { now: Date; clips: Clip[]; suggested: string | null; onApproveAll: () => void; pendingCount: number }) {
  const preferred = upcomingSlots(now, 7).filter((d) => d > now);
  const end = new Date(now); end.setDate(end.getDate() + 7); end.setHours(0, 0, 0, 0);
  const chosen = clips.flatMap((c) => c.slot && new Date(c.slot) > now && new Date(c.slot) < end ? [new Date(c.slot)] : []);
  const slots = [...new Map([...preferred, ...chosen].map((d) => [d.toISOString(), d])).values()].sort((a, b) => a.getTime() - b.getTime());
  const byslot = new Map<string, Clip>(clips.flatMap((c) => c.status !== "pending" && c.slot ? [[c.slot, c] as [string, Clip]] : []));
  const free = slots.filter((d) => !byslot.has(d.toISOString())).length;
  return (
    <aside className="rounded-[18px] bg-panel border border-edge p-5 self-start lg:sticky lg:top-5">
      <div className="flex items-center justify-between">
        <h2 className="font-display font-semibold text-[16px]">Semana</h2>
        <span className="text-[12px] text-muted-foreground">{free} sugestões livres</span>
      </div>
      <div className="mt-4 space-y-2 max-h-[420px] overflow-y-auto pr-1">
        {slots.map((d) => {
          const iso = d.toISOString();
          const c = byslot.get(iso);
          const isSug = !c && iso === suggested;
          return (
            <div key={iso} className="flex items-center gap-3">
              <span className="w-9 text-[13px] text-muted-foreground">{DAY_SHORT[d.getDay()]}</span>
              <div className={cn("flex-1 rounded-lg px-3 py-2.5 text-[13px] truncate",
                c ? "bg-cyan/15 border border-cyan/60" : isSug ? "bg-pink/15 border border-pink/60" : "border border-dashed border-edge text-muted-foreground")}>
                {d.toTimeString().slice(0, 5)} · {c ? shortTitle(c.title) : isSug ? "Escolhido" : "Sugestão"}
              </div>
            </div>
          );
        })}
      </div>
      <Button variant="outline" onClick={onApproveAll} disabled={pendingCount === 0} className="mt-5 w-full h-11 rounded-full border border-cyan text-cyan font-semibold text-[14px] hover:bg-cyan/10 disabled:opacity-40">
        Salvar todos na agenda
      </Button>
      {pendingCount > 0 && <p className="text-[11px] text-muted-foreground text-center mt-2">Somente com data, hora e destinos escolhidos em cada clipe.</p>}
    </aside>
  );
}

function shortTitle(t: string) {
  const s = t.toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function AccountStatus() {
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="outline" size="sm"><CalendarClock /> Contas e postagem</Button></DialogTrigger>
      <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Contas de destino</DialogTitle>
          <DialogDescription>Nenhuma conta autorizada. Colar o link de uma live não conecta suas redes nem autoriza postagens.</DialogDescription>
        </DialogHeader>
        <div className="divide-y divide-edge">
          {SOCIALS.map((s) => <div key={s.id} className="flex flex-wrap justify-between gap-2 py-3 text-[14px]"><span>{s.label}</span><span className="text-pink">Não conectada</span></div>)}
        </div>
        <p className="text-[13px] text-muted-foreground">A postagem automática ainda precisa ser configurada e autorizada em cada rede. Entrar no Clipadas.AI não substitui essa autorização.</p>
        <p className="text-[13px] text-muted-foreground">Seus cortes são salvos na sua conta. A agenda apenas organiza horários; não envia vídeos às redes.</p>
      </DialogContent>
    </Dialog>
  );
}
