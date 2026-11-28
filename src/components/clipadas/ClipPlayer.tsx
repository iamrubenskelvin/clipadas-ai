import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { Pause, Play, Volume2, VolumeX, Film } from "lucide-react";
import { Button } from "@/components/ui/button";
import { preciseTime, VIDEO_HEIGHT, VIDEO_WIDTH } from "@/lib/clip-media";
import { activeCaption, normalizeCaptionStyle, type CaptionStyle } from "@/lib/caption-style";
import { captionFont, captionLayout, drawCaption, drawWatermark, watermarkLayout, type WatermarkContent } from "@/lib/caption-render";
import { normalizeWatermarkStyle, type Rect, type WatermarkStyle } from "@/lib/watermark-style";
import type { Clip } from "@/lib/clipadas";
import { censorGain, profanityIntervals } from "@/lib/profanity";
import { cn } from "@/lib/utils";

interface Handles { caption: Rect | null; watermark: Rect | null }

export function ClipPlayer({ clip, channel, style, watermark, watermarkImage, sourceUrl, seek, onTime, onCaptionMove, onWatermarkMove }: {
  clip: Clip; channel: string; style: CaptionStyle; watermark: WatermarkStyle; watermarkImage: HTMLImageElement | null; sourceUrl?: string | undefined;
  seek?: { time: number; serial: number } | undefined; onTime?: (time: number) => void;
  /** When given, the caption / watermark can be dragged on the preview (and nudged with arrow keys). */
  onCaptionMove?: ((style: CaptionStyle) => void) | undefined; onWatermarkMove?: ((style: WatermarkStyle) => void) | undefined;
}) {
  const [position, setPosition] = useState(clip.start), [playing, setPlaying] = useState(false), [muted, setMuted] = useState(false);
  const [handles, setHandles] = useState<Handles>({ caption: null, watermark: null });
  const video = useRef<HTMLVideoElement>(null);
  const base = useRef<{ caption: CaptionStyle; watermark: WatermarkStyle; mark: Rect | null } | null>(null);
  useEffect(() => { setPosition(clip.start); if (video.current) video.current.currentTime = clip.start; }, [clip.id, clip.start, clip.end]);
  useEffect(() => { if (!seek) return; setPlaying(false); setPosition(seek.time); if (video.current) video.current.currentTime = seek.time; }, [seek]);
  useEffect(() => { onTime?.(position); }, [position, onTime]);
  // Preview censoring: same word intervals and fades as the export, applied to the player's volume every frame.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (clip.censor !== true) { element.volume = 1; return; }
    const intervals = profanityIntervals(clip.captions, clip.start, clip.end);
    let raf = 0;
    const tick = () => { element.volume = censorGain(intervals, element.currentTime); raf = requestAnimationFrame(tick); };
    tick();
    return () => { cancelAnimationFrame(raf); element.volume = 1; };
  }, [clip.censor, clip.captions, clip.start, clip.end, sourceUrl]);
  useEffect(() => { if (!video.current) return; if (playing) void video.current.play().catch(() => setPlaying(false)); else video.current.pause(); }, [playing, sourceUrl]);
  const begin = () => { base.current = { caption: style, watermark, mark: handles.watermark }; };
  const moveCaption = (dx: number, dy: number) => { const from = base.current?.caption ?? style; onCaptionMove?.(normalizeCaptionStyle({ ...from, x: from.x + dx, y: from.y + dy }, from)); };
  const moveWatermark = (dx: number, dy: number) => {
    const from = base.current?.watermark ?? watermark, mark = base.current?.mark ?? handles.watermark;
    if (!mark) return;
    const cx = (mark.left + mark.width / 2) / VIDEO_WIDTH * 100, cy = (mark.top + mark.height / 2) / VIDEO_HEIGHT * 100;
    onWatermarkMove?.(normalizeWatermarkStyle({ ...from, anchor: "free", x: cx + dx, y: cy + dy }, from));
  };
  return <div className="relative aspect-[9/16] rounded-xl overflow-hidden border border-cyan glow-cyan bg-ink select-none">
    {sourceUrl ? <video ref={video} src={sourceUrl} playsInline muted={muted} className="absolute inset-0 w-full h-full object-cover" onLoadedMetadata={(e) => { e.currentTarget.currentTime = clip.start; }} onTimeUpdate={(e) => { const element = e.currentTarget; if (playing && element.currentTime >= clip.end) { element.pause(); setPlaying(false); } setPosition(element.currentTime); }} /> : <div className="absolute inset-0 flex items-center justify-center"><Film className="text-muted-foreground w-10 h-10" /></div>}
    <OverlayCanvas clip={clip} channel={channel} style={style} watermark={watermark} watermarkImage={watermarkImage} time={position} playing={playing} video={video} onHandles={setHandles} />
    {!playing && <div className="absolute inset-0 pointer-events-none">
      {onWatermarkMove && handles.watermark && <DragHandle rect={handles.watermark} label="Marca-d'água" onStart={begin} onMove={moveWatermark} />}
      {onCaptionMove && handles.caption && <DragHandle rect={handles.caption} label="Legenda" onStart={begin} onMove={moveCaption} />}
    </div>}
    <div className="absolute top-2 right-2 flex gap-1"><Button variant="ghost" size="icon" title={muted ? "Ativar áudio" : "Silenciar"} aria-label={muted ? "Ativar áudio" : "Silenciar áudio"} onClick={() => setMuted((value) => !value)} className="bg-background/70" disabled={!sourceUrl}>{muted ? <VolumeX /> : <Volume2 />}</Button><Button variant="ghost" size="icon" onClick={() => { if (!playing && position >= clip.end) { setPosition(clip.start); if (video.current) video.current.currentTime = clip.start; } setPlaying((value) => !value); }} aria-label={playing ? "Pausar" : "Reproduzir"} title={playing ? "Pausar" : "Reproduzir"} disabled={!sourceUrl} className="bg-background/70">{playing ? <Pause /> : <Play />}</Button></div>
    <div className="absolute inset-x-0 bottom-0 p-2 bg-background/70"><div className="flex justify-between text-[10px] mb-1"><span>{preciseTime(Math.max(0, position - clip.start))}</span><span>{preciseTime(clip.end - clip.start)}</span></div><input type="range" aria-label="Reproduzir posição no corte" min={clip.start} max={clip.end} step={1 / 30} value={Math.min(clip.end, Math.max(clip.start, position))} onChange={(e) => { const time = Number(e.target.value); setPlaying(false); setPosition(time); if (video.current) video.current.currentTime = time; }} className="w-full h-2" /></div>
  </div>;
}

/** Drag target drawn over the canvas (editor only, never exported). Moves are reported as % of the frame. */
function DragHandle({ rect, label, onStart, onMove }: { rect: Rect; label: string; onStart: () => void; onMove: (dx: number, dy: number) => void }) {
  const drag = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const [active, setActive] = useState(false);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const frame = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!frame) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, w: frame.width, h: frame.height }; setActive(true); onStart();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => { const d = drag.current; if (d) onMove((e.clientX - d.x) / d.w * 100, (e.clientY - d.y) / d.h * 100); };
  const up = () => { drag.current = null; setActive(false); };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 5 : 1, delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!delta) return;
    e.preventDefault(); onStart(); onMove(delta[0] ?? 0, delta[1] ?? 0);
  };
  return <div role="button" tabIndex={0} aria-label={`Arrastar ${label.toLowerCase()} · setas para mover`} title={`Arraste para posicionar a ${label.toLowerCase()}`} data-testid={`drag-${label === "Legenda" ? "caption" : "watermark"}`}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
    style={{ left: `${rect.left / VIDEO_WIDTH * 100}%`, top: `${rect.top / VIDEO_HEIGHT * 100}%`, width: `${rect.width / VIDEO_WIDTH * 100}%`, height: `${rect.height / VIDEO_HEIGHT * 100}%` }}
    className={cn("group absolute pointer-events-auto touch-none cursor-move rounded border border-dashed outline-none transition-colors", active ? "border-cyan bg-cyan/10" : "border-cyan/40 hover:border-cyan focus-visible:border-cyan")}>
    <span className={cn("absolute -top-4 left-0 px-1 rounded bg-background/80 text-[9px] leading-4 text-cyan whitespace-nowrap", active ? "block" : "hidden group-hover:block group-focus-visible:block")}>{label}</span>
  </div>;
}

/** Full-resolution 720 × 1280 watermark + caption layer, drawn by the same functions as the export and scaled to the player. */
function OverlayCanvas({ clip, channel, style, watermark, watermarkImage, time, playing, video, onHandles }: {
  clip: Clip; channel: string; style: CaptionStyle; watermark: WatermarkStyle; watermarkImage: HTMLImageElement | null; time: number; playing: boolean;
  video: RefObject<HTMLVideoElement | null>; onHandles: (handles: Handles) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fontsReady, setFontsReady] = useState(0);
  const [colors, setColors] = useState({ text: "#ffffff", stroke: "#000000" });
  useEffect(() => { const theme = getComputedStyle(document.documentElement); setColors({ text: theme.getPropertyValue("--foreground").trim() || "#ffffff", stroke: theme.getPropertyValue("--ink").trim() || "#000000" }); }, []);
  useEffect(() => { let alive = true; void Promise.all([document.fonts.load(captionFont(style), "AÁÇÉÃ"), document.fonts.load("700 60px 'Chakra Petch'", "@")]).then(() => { if (alive) setFontsReady((n) => n + 1); }).catch(() => {}); return () => { alive = false; }; }, [style]);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const mark: WatermarkContent = { image: watermarkImage, text: `@${channel}`, colors };
    const paint = (at: number) => {
      ctx.clearRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
      drawWatermark(ctx, watermark, mark, VIDEO_WIDTH, VIDEO_HEIGHT);
      const caption = activeCaption(clip.captions, at, clip.censor === true);
      drawCaption(ctx, style, caption, VIDEO_WIDTH, VIDEO_HEIGHT);
      return caption;
    };
    if (!playing) {
      const caption = paint(time);
      // Drag target for the caption: the word on screen, or the first word of the clip when none is showing right now.
      const first = clip.captions.find((cue) => cue.end > clip.start && cue.start < clip.end);
      const text = caption?.text || first?.words?.[0]?.text || first?.text.split(/\s+/)[0] || "Legenda";
      const layout = captionLayout(ctx, style, text, VIDEO_WIDTH, VIDEO_HEIGHT);
      const captionRect = { left: layout.left, top: layout.top, width: layout.blockW, height: layout.blockH };
      onHandles({ caption: captionRect, watermark: watermarkLayout(ctx, watermark, mark, VIDEO_WIDTH, VIDEO_HEIGHT)?.rect ?? null });
      return;
    }
    let raf = 0;
    const loop = () => { paint(video.current?.currentTime ?? time); raf = requestAnimationFrame(loop); };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [clip.captions, clip.censor, clip.start, clip.end, channel, colors, style, watermark, watermarkImage, time, playing, video, fontsReady, onHandles]);
  return <canvas ref={canvas} width={VIDEO_WIDTH} height={VIDEO_HEIGHT} aria-hidden="true" data-testid="caption-layer" className="absolute inset-0 w-full h-full pointer-events-none" />;
}
