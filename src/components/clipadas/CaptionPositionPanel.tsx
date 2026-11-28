import { useState } from "react";
import { toast } from "sonner";
import { AlignCenterVertical, Copy, Move, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LIMITS, normalizeCaptionStyle, withCaptionPosition, type CaptionStyle } from "@/lib/caption-style";
import { applyCaptionPositionToAll, saveCaptionPositionDefault } from "@/lib/clipadas-store";
import { NumberField } from "./NumberField";

type Field = "x" | "y" | "size" | "scale";
const FIELDS: { field: Field; label: string; unit: string }[] = [
  { field: "x", label: "Horizontal", unit: "%" }, { field: "y", label: "Vertical", unit: "%" },
  { field: "size", label: "Tamanho", unit: "px" }, { field: "scale", label: "Escala", unit: "%" },
];

/** Where the caption sits and how big it is; the same values can also be set by dragging the caption on the preview. */
export function CaptionPositionPanel({ style, fallback, disabled, onChange }: { style: CaptionStyle; fallback: CaptionStyle; disabled: boolean; onChange: (style: CaptionStyle) => void }) {
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<CaptionStyle>) => onChange(normalizeCaptionStyle({ ...style, ...patch }, style));
  async function saveDefault() {
    setBusy(true);
    try { await saveCaptionPositionDefault(style); toast.success("Posição salva como seu padrão para os próximos projetos"); }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : "Não foi possível salvar o padrão."); }
    finally { setBusy(false); }
  }
  return (
    <details className="mt-3 rounded-[14px] border border-edge bg-background/40">
      <summary className="cursor-pointer list-none px-4 py-3 flex items-center gap-2 text-[13px] font-semibold"><Move className="w-4 h-4 text-cyan" /> Posição da legenda <span className="ml-auto text-[12px] font-normal text-muted-foreground font-mono">{Math.round(style.x)}% · {Math.round(style.y)}%</span></summary>
      <div className="px-4 pb-4 space-y-4">
        <p className="text-[11px] text-muted-foreground">Arraste a legenda no vídeo ao lado (com o vídeo pausado) ou use os campos abaixo. A posição é proporcional ao quadro 9:16 e fica igual no arquivo exportado.</p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          {FIELDS.map(({ field, label, unit }) => {
            const [min, max] = LIMITS[field];
            return <div key={field} className="space-y-1">
              <NumberField label={label} value={style[field]} min={min} max={max} unit={unit} disabled={disabled} onChange={(value) => set({ [field]: value })} />
              <input type="range" aria-label={`${label} (controle deslizante)`} min={min} max={max} step={1} value={style[field]} disabled={disabled} onChange={(e) => set({ [field]: Number(e.target.value) })} className="block w-full" />
            </div>;
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => set({ x: 50, align: "center" })}><AlignCenterVertical /> Centralizar</Button>
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(withCaptionPosition(style, fallback))} className="border border-edge"><RotateCcw /> Restaurar posição padrão</Button>
        </div>
        <div className="flex flex-col gap-2">
          <Button type="button" variant="outline" disabled={disabled} onClick={() => { applyCaptionPositionToAll(style); toast.success("Posição e tamanho aplicados a todos os cortes deste projeto"); }}><Copy /> Aplicar posição a todos os cortes</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void saveDefault()}><Save /> Salvar posição como meu padrão</Button>
        </div>
      </div>
    </details>
  );
}
