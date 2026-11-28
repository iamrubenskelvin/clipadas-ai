import { useState } from "react";
import { toast } from "sonner";
import { AlignCenter, AlignLeft, AlignRight, Bold, CaseUpper, Copy, Italic, RotateCcw, Save, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CAPTION_COLORS, CAPTION_FONTS, CAPTION_PRESETS, LIMITS, MARQVI_STYLE, normalizeCaptionStyle, type CaptionFont, type CaptionStyle } from "@/lib/caption-style";
import { applyCaptionStyleToAll, saveCaptionDefault } from "@/lib/clipadas-store";
import { cn } from "@/lib/utils";

type NumberKey = keyof typeof LIMITS;

function Range({ label, field, value, unit = "", disabled, onChange }: { label: string; field: NumberKey; value: number; unit?: string; disabled: boolean; onChange: (field: NumberKey, value: number) => void }) {
  const [min, max] = LIMITS[field];
  return <label className="block text-[11px] text-muted-foreground">
    <span className="flex justify-between"><span>{label}</span><span className="text-cyan font-mono">{Math.round(value)}{unit}</span></span>
    <input type="range" aria-label={label} min={min} max={max} step={1} value={value} disabled={disabled} onChange={(e) => onChange(field, Number(e.target.value))} className="block w-full" />
  </label>;
}

function Toggle({ label, pressed, disabled, onClick, children }: { label: string; pressed: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return <Button type="button" variant="ghost" size="sm" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}
    className={cn("h-9 rounded-lg border text-[12px]", pressed ? "bg-secondary border-transparent text-foreground" : "border-edge text-muted-foreground")}>{children}</Button>;
}

/** Caption look editor for one clip, with presets, MARQVI defaults, apply-to-all and save-as-default. */
export function CaptionStylePanel({ style, disabled, onChange }: { style: CaptionStyle; disabled: boolean; onChange: (style: CaptionStyle) => void }) {
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<CaptionStyle>) => onChange(normalizeCaptionStyle({ ...style, ...patch, preset: patch.preset ?? "personalizado" }));
  const number = (field: NumberKey, value: number) => set({ [field]: value });
  const presetLabel = CAPTION_PRESETS.find((p) => p.id === style.preset)?.label ?? "Personalizado";

  async function saveDefault() {
    setBusy(true);
    try { await saveCaptionDefault(style); toast.success("Estilo salvo como seu padrão para os próximos projetos"); }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : "Não foi possível salvar o padrão."); }
    finally { setBusy(false); }
  }

  return (
    <details className="mt-3 rounded-[14px] border border-edge bg-background/40 group">
      <summary className="cursor-pointer list-none px-4 py-3 flex items-center gap-2 text-[13px] font-semibold"><Type className="w-4 h-4 text-cyan" /> Estilo das legendas <span className="ml-auto text-[12px] font-normal text-sun">{presetLabel}</span></summary>
      <div className="px-4 pb-4 space-y-4">
        <div>
          <div className="text-[11px] text-muted-foreground mb-1.5">Estilos predefinidos</div>
          <div className="flex flex-wrap gap-2">
            {CAPTION_PRESETS.map((preset) => <Button key={preset.id} type="button" variant="ghost" size="sm" aria-pressed={style.preset === preset.id} disabled={disabled} onClick={() => onChange({ ...preset.style })}
              className={cn("h-8 rounded-full border text-[12px]", style.preset === preset.id ? "bg-secondary border-transparent text-foreground" : "border-edge text-muted-foreground")}>{preset.label}</Button>)}
          </div>
        </div>
        <label className="block text-[11px] text-muted-foreground">Fonte
          <select aria-label="Fonte da legenda" value={style.font} disabled={disabled} onChange={(e) => set({ font: e.target.value as CaptionFont })} className="mt-1 w-full h-9 px-2 rounded-lg border border-edge bg-background text-foreground text-[13px]">
            {CAPTION_FONTS.map((font) => <option key={font.id} value={font.id}>{font.label}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <Toggle label="Negrito" pressed={style.bold} disabled={disabled} onClick={() => set({ bold: !style.bold })}><Bold /></Toggle>
          <Toggle label="Itálico" pressed={style.italic} disabled={disabled} onClick={() => set({ italic: !style.italic })}><Italic /></Toggle>
          <Toggle label="Caixa alta" pressed={style.uppercase} disabled={disabled} onClick={() => set({ uppercase: !style.uppercase })}><CaseUpper /></Toggle>
          <span className="w-px bg-edge mx-1" />
          <Toggle label="Alinhar à esquerda" pressed={style.align === "left"} disabled={disabled} onClick={() => set({ align: "left" })}><AlignLeft /></Toggle>
          <Toggle label="Centralizar" pressed={style.align === "center"} disabled={disabled} onClick={() => set({ align: "center" })}><AlignCenter /></Toggle>
          <Toggle label="Alinhar à direita" pressed={style.align === "right"} disabled={disabled} onClick={() => set({ align: "right" })}><AlignRight /></Toggle>
        </div>
        <div>
          <div className="text-[11px] text-muted-foreground mb-1.5">Cor</div>
          <div className="flex flex-wrap items-center gap-2">
            {CAPTION_COLORS.map((color) => <button key={color.value} type="button" title={color.name} aria-label={`Cor ${color.name}`} aria-pressed={style.color === color.value} disabled={disabled} onClick={() => set({ color: color.value })}
              style={{ backgroundColor: color.value }} className={cn("w-8 h-8 rounded-full border-2 transition", style.color === color.value ? "border-cyan scale-110" : "border-edge")} />)}
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">Outra<input type="color" aria-label="Cor personalizada" value={style.color.toLowerCase()} disabled={disabled} onChange={(e) => set({ color: e.target.value })} className="w-8 h-8 rounded bg-transparent" /></label>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Range label="Contorno" field="stroke" value={style.stroke} unit="px" disabled={disabled} onChange={number} />
          <label className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">Plano de fundo<input type="checkbox" aria-label="Plano de fundo" checked={style.background} disabled={disabled} onChange={(e) => set({ background: e.target.checked })} className="w-4 h-4" /></label>
        </div>
        <fieldset className="grid grid-cols-2 gap-x-4 gap-y-3">
          <legend className="text-[11px] text-muted-foreground mb-1.5">Sombra</legend>
          <Range label="Opacidade" field="shadowOpacity" value={style.shadowOpacity} unit="%" disabled={disabled} onChange={number} />
          <Range label="Indefinição" field="shadowBlur" value={style.shadowBlur} unit="px" disabled={disabled} onChange={number} />
          <Range label="Distância" field="shadowDistance" value={style.shadowDistance} unit="px" disabled={disabled} onChange={number} />
          <Range label="Ângulo" field="shadowAngle" value={style.shadowAngle} unit="°" disabled={disabled} onChange={number} />
        </fieldset>
        <div className="flex flex-col gap-2">
          <Button type="button" variant="outline" disabled={disabled} onClick={() => { applyCaptionStyleToAll(style); toast.success("Estilo aplicado a todas as legendas principais deste projeto"); }}><Copy /> Aplicar a todas as legendas principais</Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void saveDefault()} className="flex-1"><Save /> Salvar como meu padrão</Button>
            <Button type="button" variant="ghost" disabled={disabled} onClick={() => onChange({ ...MARQVI_STYLE })} className="border border-edge"><RotateCcw /> MARQVI</Button>
          </div>
        </div>
      </div>
    </details>
  );
}
