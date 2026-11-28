import { useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDownLeft, ArrowDownRight, ArrowUpLeft, ArrowUpRight, Copy, ImagePlus, Loader2, Save, Stamp, Trash2, Crosshair } from "lucide-react";
import { Button } from "@/components/ui/button";
import { applyWatermarkToAll, saveWatermarkDefault, uploadWatermarkImage } from "@/lib/clipadas-store";
import { heightPercentFor, normalizeWatermarkStyle, widthPercentFor, WATERMARK_IMAGE_TYPES, WATERMARK_LIMITS, type WatermarkAnchor, type WatermarkStyle } from "@/lib/watermark-style";
import { cn } from "@/lib/utils";
import { NumberField } from "./NumberField";

const CORNERS: { anchor: WatermarkAnchor; label: string; icon: typeof ArrowUpLeft }[] = [
  { anchor: "top-left", label: "Canto superior esquerdo", icon: ArrowUpLeft }, { anchor: "top-right", label: "Canto superior direito", icon: ArrowUpRight },
  { anchor: "bottom-left", label: "Canto inferior esquerdo", icon: ArrowDownLeft }, { anchor: "bottom-right", label: "Canto inferior direito", icon: ArrowDownRight },
];

function Slider({ label, value, min, max, unit, disabled, onChange }: { label: string; value: number; min: number; max: number; unit: string; disabled: boolean; onChange: (value: number) => void }) {
  return <div className="space-y-1">
    <NumberField label={label} value={value} min={min} max={max} unit={unit} disabled={disabled} onChange={onChange} />
    <input type="range" aria-label={`${label} (controle deslizante)`} min={min} max={max} step={1} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} className="block w-full" />
  </div>;
}

/** Watermark image, size, opacity and position for one clip, with apply-to-all and save-as-default. */
export function WatermarkPanel({ style, image, imageError, onRetryImage, channel, disabled, onChange }: { style: WatermarkStyle; image: HTMLImageElement | null; imageError: string | null; onRetryImage?: () => void; channel: string; disabled: boolean; onChange: (style: WatermarkStyle) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false), [saving, setSaving] = useState(false);
  const set = (patch: Partial<WatermarkStyle>) => onChange(normalizeWatermarkStyle({ ...style, ...patch }, style));
  const natural = image?.naturalWidth ? { width: image.naturalWidth, height: image.naturalHeight } : null;
  const heightPct = natural ? heightPercentFor(style.width, natural) : 0;

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try { const { path, name } = await uploadWatermarkImage(file); set({ imagePath: path, imageName: name }); toast.success("Imagem da marca-d'água enviada"); }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : "Não foi possível enviar a imagem."); }
    finally { setUploading(false); if (input.current) input.current.value = ""; }
  }
  async function saveDefault() {
    setSaving(true);
    try { await saveWatermarkDefault(style); toast.success("Marca-d'água salva como seu padrão para os próximos projetos"); }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : "Não foi possível salvar o padrão."); }
    finally { setSaving(false); }
  }

  return (
    <details className="mt-3 rounded-[14px] border border-edge bg-background/40">
      <summary className="cursor-pointer list-none px-4 py-3 flex items-center gap-2 text-[13px] font-semibold"><Stamp className="w-4 h-4 text-cyan" /> Marca-d'água <span className="ml-auto text-[12px] font-normal text-muted-foreground truncate max-w-[50%]">{style.imagePath ? style.imageName || "Imagem" : `@${channel}`}</span></summary>
      <div className="px-4 pb-4 space-y-4">
        <div className="space-y-2">
          <input ref={input} type="file" accept={WATERMARK_IMAGE_TYPES.join(",")} className="hidden" aria-label="Arquivo da marca-d'água" onChange={(e) => void upload(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={disabled || uploading} onClick={() => input.current?.click()}>{uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />} {style.imagePath ? "Trocar imagem" : "Enviar imagem"}</Button>
            {style.imagePath && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => set({ imagePath: null, imageName: "" })} className="border border-edge"><Trash2 /> Remover imagem</Button>}
          </div>
          <p className="text-[11px] text-muted-foreground">{style.imagePath ? (imageError ?? (image ? `${image.naturalWidth} × ${image.naturalHeight} px · proporção preservada` : "Carregando imagem…")) : `Sem imagem: o vídeo mostra o texto @${channel}. PNG com fundo transparente fica melhor (até 5 MB).`}</p>
          {style.imagePath && imageError && onRetryImage && <Button type="button" variant="outline" size="sm" onClick={onRetryImage}>Tentar de novo</Button>}
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Slider label="Opacidade" value={style.opacity} min={WATERMARK_LIMITS.opacity[0]} max={WATERMARK_LIMITS.opacity[1]} unit="%" disabled={disabled} onChange={(opacity) => set({ opacity })} />
          <Slider label="Escala" value={style.scale} min={WATERMARK_LIMITS.scale[0]} max={WATERMARK_LIMITS.scale[1]} unit="%" disabled={disabled} onChange={(scale) => set({ scale })} />
          {natural && <>
            <Slider label="Largura" value={style.width} min={WATERMARK_LIMITS.width[0]} max={WATERMARK_LIMITS.width[1]} unit="%" disabled={disabled} onChange={(width) => set({ width })} />
            <Slider label="Altura" value={heightPct} min={heightPercentFor(WATERMARK_LIMITS.width[0], natural)} max={heightPercentFor(WATERMARK_LIMITS.width[1], natural)} unit="%" disabled={disabled} onChange={(height) => set({ width: widthPercentFor(height, natural) })} />
          </>}
        </div>
        <div className="space-y-2">
          <div className="text-[11px] text-muted-foreground">Posição · arraste a marca no vídeo ou use um atalho</div>
          <div className="flex flex-wrap gap-2">
            {CORNERS.map(({ anchor, label, icon: Icon }) => <Button key={anchor} type="button" variant="ghost" size="icon" title={label} aria-label={label} aria-pressed={style.anchor === anchor} disabled={disabled} onClick={() => set({ anchor })}
              className={cn("rounded-lg border", style.anchor === anchor ? "bg-secondary border-transparent text-foreground" : "border-edge text-muted-foreground")}><Icon /></Button>)}
            <Button type="button" variant="ghost" size="sm" aria-pressed={style.anchor === "free" && style.x === 50 && style.y === 50} disabled={disabled} onClick={() => set({ anchor: "free", x: 50, y: 50 })} className="rounded-lg border border-edge"><Crosshair /> Centro</Button>
          </div>
          {style.anchor === "free"
            ? <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              <NumberField label="Horizontal" value={style.x} min={0} max={100} unit="%" disabled={disabled} onChange={(x) => set({ x })} />
              <NumberField label="Vertical" value={style.y} min={0} max={100} unit="%" disabled={disabled} onChange={(y) => set({ y })} />
            </div>
            : <Slider label="Distância das bordas" value={style.margin} min={WATERMARK_LIMITS.margin[0]} max={WATERMARK_LIMITS.margin[1]} unit="px" disabled={disabled} onChange={(margin) => set({ margin })} />}
        </div>
        <div className="flex flex-col gap-2">
          <Button type="button" variant="outline" disabled={disabled} onClick={() => { applyWatermarkToAll(style); toast.success("Marca-d'água aplicada a todos os cortes deste projeto"); }}><Copy /> Aplicar a todos os cortes</Button>
          <Button type="button" variant="outline" disabled={saving} onClick={() => void saveDefault()}><Save /> Salvar como meu padrão</Button>
        </div>
      </div>
    </details>
  );
}
