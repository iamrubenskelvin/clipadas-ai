import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, CalendarClock, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Brand } from "@/components/clipadas/Brand";
import { AccountButton, useAuth } from "@/components/clipadas/Auth";
import { Button } from "@/components/ui/button";
import { useStore, setState } from "@/lib/clipadas-store";
import { distributeAfterLive } from "@/lib/editorial-calendar";
import { localDateTime, parseLocalSlot, scheduleError, type Clip, type ClipStatus, type Social } from "@/lib/clipadas";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/calendario")({ head: () => ({ meta: [
  { title: "Calendário editorial pós-live — CLIPADAS.AI" },
  { name: "description", content: "Organize os cortes das suas lives por data, horário, plataforma e status de publicação." },
  { property: "og:title", content: "Calendário editorial — CLIPADAS.AI" },
  { property: "og:description", content: "Agenda de cortes para TikTok, Instagram Reels e YouTube Shorts após cada live." },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
] }), component: EditorialCalendar });
const platforms: { id: Social; name: string }[] = [{ id: "tiktok", name: "TikTok" }, { id: "reels", name: "Instagram Reels" }, { id: "shorts", name: "YouTube Shorts" }];
const dayKey = (d: Date) => localDateTime(d.toISOString()).slice(0, 10);

function EditorialCalendar() {
  const store = useStore(), { user } = useAuth();
  const [projectId, setProjectId] = useState<string>(""), [month, setMonth] = useState(() => new Date()), [selectedDay, setSelectedDay] = useState<string | null>(null), [liveDay, setLiveDay] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { if (!projectId && store.projects[0]) setProjectId(store.projectId ?? store.projects[0].id); }, [store.projects, store.projectId, projectId]);
  const project = store.projects.find((p) => p.id === projectId);
  useEffect(() => { if (project) setLiveDay(dayKey(new Date(project.live_ended_at ?? project.created_at))); }, [project?.id, project?.live_ended_at]);
  const clips = projectId === store.projectId ? store.clips : (project?.clips ?? []) as unknown as Clip[];
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = new Date(first); gridStart.setDate(1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, index) => { const d = new Date(gridStart); d.setDate(d.getDate() + index); return d; });
  const shown = selectedDay ? clips.filter((c) => c.slot && dayKey(new Date(c.slot)) === selectedDay) : clips;

  async function save(transform: (latest: Clip[]) => Clip[], liveEnded?: string) {
    if (!project || !user) return;
    if (store.saving) { toast.error("Aguarde salvar as alterações do editor."); return; }
    setBusy(true);
    try {
      const latest = await supabase.from("clipadas_projects").select("clips").eq("id", project.id).single();
      if (latest.error || !latest.data) throw new Error("Não foi possível carregar os cortes atuais.");
      const updated = transform(latest.data.clips as unknown as Clip[]);
      const patch = { clips: updated as unknown as Json, ...(liveEnded ? { live_ended_at: liveEnded } : {}) };
      const result = await supabase.from("clipadas_projects").update(patch).eq("id", project.id).select("*").single();
      if (result.error || !result.data) throw new Error("Não foi possível salvar a agenda.");
      const saved = result.data;
      setState((s) => ({ ...s, projects: s.projects.map((p) => p.id === saved.id ? saved : p), ...(s.projectId === saved.id ? { clips: updated } : {}) }));
      toast.success("Calendário salvo.");
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : "Não foi possível salvar a agenda."); }
    finally { setBusy(false); }
  }
  function distribute() {
    const day = new Date(`${liveDay}T12:00:00`);
    if (!Number.isFinite(day.getTime())) { toast.error("Escolha a data da live."); return; }
    void save((latest) => distributeAfterLive(latest, day), day.toISOString()); setSelectedDay(null);
    const next = new Date(day); next.setDate(next.getDate() + 1); setMonth(next);
  }
  return <div className="min-h-screen">
    <header className="h-16 px-4 md:px-8 flex gap-2 items-center border-b border-edge"><Brand /><div className="ml-auto flex gap-1"><Button asChild variant="ghost" size="sm"><Link to="/fila">Cortes</Link></Button><Button asChild variant="ghost" size="sm"><Link to="/">Envio</Link></Button><AccountButton /></div></header>
    <main className="max-w-7xl mx-auto px-4 md:px-8 py-6 space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-4"><h1 className="font-display text-2xl font-semibold flex gap-2 items-center"><CalendarDays className="text-cyan" />Calendário</h1><label className="text-xs text-muted-foreground">Live<select aria-label="Live do calendário" value={projectId} onChange={(e) => { setProjectId(e.target.value); setSelectedDay(null); }} className="block mt-1 bg-background border border-edge rounded-lg p-2 max-w-full w-64 text-foreground">{!store.projects.length && <option value="">Nenhuma live</option>}{store.projects.map((p) => <option key={p.id} value={p.id}>{p.video_name}</option>)}</select></label></div>
      {!user ? <div className="py-8 text-center text-muted-foreground">Entre para acessar seu calendário.<div className="mt-3"><AccountButton /></div></div> : !project ? <p className="py-8 text-muted-foreground">Nenhum corte disponível para agendar.</p> : <>
        <div className="flex flex-wrap items-end gap-3 border-y border-edge py-4"><label className="text-xs text-muted-foreground">Data da live<input aria-label="Data da live" type="date" value={liveDay} onChange={(e) => setLiveDay(e.target.value)} className="block mt-1 bg-background border border-edge rounded-lg p-2 text-foreground" /></label><Button variant="outline" disabled={busy || !clips.some((c) => c.status === "pending")} onClick={distribute}><CalendarClock />Distribuir para amanhã</Button><span className="text-xs text-muted-foreground">{clips.filter((c) => c.status === "scheduled").length} agendados · {clips.filter((c) => c.status === "pending").length} pendentes</span></div>
        <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg capitalize">{month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</h2><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label="Mês anterior" title="Mês anterior" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft /></Button><Button variant="ghost" onClick={() => { setMonth(new Date()); setSelectedDay(null); }}>Hoje</Button><Button variant="ghost" size="icon" aria-label="Próximo mês" title="Próximo mês" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight /></Button></div></div>
        <section aria-label="Dias do calendário" className="grid grid-cols-7 border-t border-l border-edge">{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((name) => <div key={name} className="border-b border-r border-edge p-2 text-center text-xs text-muted-foreground">{name}</div>)}{days.map((day) => { const key = dayKey(day), scheduled = clips.filter((c) => c.slot && dayKey(new Date(c.slot)) === key); return <Button key={key} variant="ghost" aria-label={`Dia ${key}, ${scheduled.length} cortes`} aria-pressed={selectedDay === key} onClick={() => setSelectedDay(selectedDay === key ? null : key)} className={cn("rounded-none border-r border-b border-edge h-20 md:h-28 p-1 md:p-2 flex flex-col items-start justify-start overflow-hidden", day.getMonth() !== month.getMonth() && "text-muted-foreground", selectedDay === key && "bg-secondary ring-1 ring-inset ring-cyan")}><span className="text-xs">{day.getDate()}</span>{scheduled.length > 0 && <span className="text-cyan text-[10px] md:text-xs">{scheduled.length} cortes</span>}{scheduled.slice(0, 2).map((clip) => <span key={clip.id} className="hidden md:block w-full text-xs text-left truncate">{clip.slot && localDateTime(clip.slot).slice(11)} {clip.title}</span>)}</Button>; })}</section>
        <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="font-display font-semibold">{selectedDay ? `Cortes · ${selectedDay.split("-").reverse().join("/")}` : "Cortes da live"}</h2>{selectedDay && <Button variant="ghost" size="sm" onClick={() => setSelectedDay(null)}>Ver todos</Button>}</div>{!shown.length && <p className="text-sm text-muted-foreground py-4">Nenhum corte nesta data.</p>}{shown.map((clip) => <CalendarClip key={`${clip.id}:${clip.slot}:${clip.status}:${clip.socials.join()}`} clip={clip} disabled={busy} onSave={(patch) => void save((latest) => { const current = latest.find((c) => c.id === clip.id); if (!current) throw new Error("Corte não encontrado."); if (patch.status === "scheduled") { const error = scheduleError(patch.slot ?? null, patch.socials ?? [], new Date(), latest.filter((c) => c.id !== clip.id && c.status !== "pending").map((c) => c.slot)); if (error) throw new Error(error); } return latest.map((c) => c.id === clip.id ? { ...c, ...patch } : c); })} />)}</section>
      </>}
    </main>
  </div>;
}

function CalendarClip({ clip, disabled, onSave }: { clip: Clip; disabled: boolean; onSave: (patch: Partial<Clip>) => void }) {
  const [date, setDate] = useState(clip.slot ? localDateTime(clip.slot) : ""), [socials, setSocials] = useState<Social[]>(clip.socials), [status, setStatus] = useState<ClipStatus>(clip.status);
  return <article className="border border-edge rounded-lg p-4 space-y-3"><h3 className="font-display font-semibold text-sm break-words">{clip.title}</h3><div className="flex flex-wrap items-end gap-3"><label className="text-xs text-muted-foreground flex-1 min-w-0 w-full sm:w-auto">Data e horário<input type="datetime-local" aria-label={`Data e horário de ${clip.title}`} value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 block w-full min-w-0 p-2 border border-edge rounded-lg bg-background text-foreground" /></label><label className="text-xs text-muted-foreground">Status<select aria-label={`Status de ${clip.title}`} value={status} onChange={(e) => setStatus(e.target.value as ClipStatus)} className="mt-1 block p-2 border border-edge rounded-lg bg-background text-foreground"><option value="pending">Pendente</option><option value="scheduled">Agendado</option><option value="published">Publicado</option></select></label><Button disabled={disabled} variant="outline" onClick={() => { const slot = date ? parseLocalSlot(date) : null; if (date && !slot) { toast.error("Data inválida."); return; } onSave({ slot, socials, status }); }}>{disabled ? <Loader2 className="animate-spin" /> : <Save />}Salvar</Button></div><div className="flex flex-wrap gap-2">{platforms.map((platform) => <Button key={platform.id} variant="ghost" size="sm" aria-pressed={socials.includes(platform.id)} onClick={() => setSocials(socials.includes(platform.id) ? socials.filter((s) => s !== platform.id) : [...socials, platform.id])} className={cn("border border-edge", socials.includes(platform.id) ? "text-cyan bg-secondary" : "text-muted-foreground")}>{platform.name}</Button>)}</div></article>;
}