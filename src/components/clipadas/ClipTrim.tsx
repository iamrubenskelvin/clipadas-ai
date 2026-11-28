import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Flag, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Clip } from "@/lib/clipadas";
import { parseTime } from "@/lib/clipadas";
import { FRAME_RATE, preciseTime, trimError } from "@/lib/clip-media";

export function ClipTrim({ clip, playhead, sourceDuration, disabled, onChange, onSeek }: {
  clip: Clip; playhead: number; sourceDuration?: number | undefined; disabled: boolean;
  onChange: (start: number, end: number) => void; onSeek: (value: number) => void;
}) {
  const [initial] = useState({ start: clip.start, end: clip.end });
  const [values, setValues] = useState({ start: preciseTime(clip.start), end: preciseTime(clip.end) });
  useEffect(() => { setValues({ start: preciseTime(clip.start), end: preciseTime(clip.end) }); }, [clip.start, clip.end]);
  const min = sourceDuration === undefined ? Math.max(0, initial.start - 60) : 0;
  const max = sourceDuration ?? Math.max(initial.end + 60, clip.end);

  function commit(start: number, end: number) {
    const error = trimError(start, end, sourceDuration);
    if (error) { toast.error(error); setValues({ start: preciseTime(clip.start), end: preciseTime(clip.end) }); return; }
    onChange(Math.round(start * 1000) / 1000, Math.round(end * 1000) / 1000);
  }
  function change(which: "start" | "end", value: number) {
    commit(which === "start" ? value : clip.start, which === "end" ? value : clip.end);
  }
  return (
    <section aria-label="Ajuste do corte" className="mt-4 border-t border-edge pt-4 space-y-3">
      <div className="flex items-center justify-between gap-2"><h2 className="text-[14px] font-semibold">Corte</h2><span aria-label="Duração do corte" className="text-cyan font-mono text-[12px]">{(clip.end - clip.start).toFixed(2)} s</span></div>
      <div className="grid grid-cols-2 gap-2">
        {(["start", "end"] as const).map((which) => <label key={which} className="text-[11px] text-muted-foreground">{which === "start" ? "Início" : "Fim"}<input aria-label={which === "start" ? "Início do corte" : "Fim do corte"} disabled={disabled} value={values[which]} onChange={(e) => setValues((v) => ({ ...v, [which]: e.target.value }))} onBlur={() => { const n = parseTime(values[which]); if (n === null) { toast.error("Use mm:ss.cc"); setValues({ start: preciseTime(clip.start), end: preciseTime(clip.end) }); } else change(which, n); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className="mt-1 w-full h-9 rounded-lg bg-background border border-edge px-2 text-[12px] text-foreground font-mono outline-none focus:border-cyan" /></label>)}
      </div>
      {(["start", "end"] as const).map((which) => <label key={which} className="block text-[11px] text-muted-foreground">{which === "start" ? "Ajustar início" : "Ajustar fim"}<input type="range" aria-label={which === "start" ? "Ajustar início" : "Ajustar fim"} disabled={disabled} min={min} max={max} step={1 / FRAME_RATE} value={clip[which]} onChange={(e) => change(which, Number(e.target.value))} className="block w-full" /></label>)}
      <label className="block text-[11px] text-muted-foreground">Posição · <span className="font-mono text-cyan">{preciseTime(playhead)}</span><input aria-label="Posição precisa" type="range" min={min} max={max} step={1 / FRAME_RATE} value={Math.min(max, Math.max(min, playhead))} onChange={(e) => onSeek(Number(e.target.value))} className="w-full block" /></label>
      <div className="flex items-center justify-between gap-1">
        <Button variant="outline" size="icon" title="Recuar um quadro (1/30 s)" aria-label="Recuar um quadro" onClick={() => onSeek(Math.max(min, playhead - 1 / FRAME_RATE))}><ChevronLeft /></Button>
        <Button variant="outline" size="sm" title="Marcar início na posição atual" disabled={disabled} onClick={() => change("start", playhead)}><Flag /> Início</Button>
        <Button variant="outline" size="sm" title="Marcar fim na posição atual" disabled={disabled} onClick={() => change("end", playhead)}><Flag /> Fim</Button>
        <Button variant="outline" size="icon" title="Avançar um quadro (1/30 s)" aria-label="Avançar um quadro" onClick={() => onSeek(Math.min(max, playhead + 1 / FRAME_RATE))}><ChevronRight /></Button>
      </div>
      <Button variant="ghost" size="sm" className="w-full" disabled={disabled} onClick={() => { commit(initial.start, initial.end); onSeek(initial.start); }}><RotateCcw /> Restaurar corte</Button>
    </section>
  );
}