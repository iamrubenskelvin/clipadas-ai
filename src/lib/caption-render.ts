import { CAPTION_FONTS, type ActiveCaption, type CaptionStyle } from "./caption-style";
import { imageContentSize, watermarkRect, WATERMARK_TEXT_PX, type Rect, type WatermarkStyle } from "./watermark-style";

/** Safe margin on each side of the 720 × 1280 frame, in pixels. */
export const SAFE_MARGIN = 48;

export function captionFont(style: CaptionStyle) {
  const font = CAPTION_FONTS.find((f) => f.id === style.font) ?? CAPTION_FONTS[0];
  const size = Math.round(style.size * style.scale / 100);
  return `${style.italic ? "italic " : ""}${style.bold ? font.bold : font.regular} ${size}px "${font.id}", sans-serif`;
}

/** Waits for the caption web font so the canvas never draws a fallback face. */
export async function loadCaptionFont(style: CaptionStyle) {
  try { await document.fonts.load(captionFont(style), "AÁÇÉÃ"); } catch { /* the browser falls back to sans-serif */ }
}

/** Short "pop" when a word appears; identical in preview and export because both use this function. */
export function popScale(since: number, mode: ActiveCaption["mode"]) {
  const t = Math.max(0, since);
  return mode === "word" && t < 0.09 ? 0.86 + 0.14 * (t / 0.09) : 1;
}

/** Line breaking and placement of a caption on the 720-wide frame; shared by drawing and the editor's drag handle. */
export function captionLayout(ctx: CanvasRenderingContext2D, style: CaptionStyle, rawText: string, width: number, height: number) {
  const unit = width / 720;
  const text = style.uppercase ? rawText.toLocaleUpperCase("pt-BR") : rawText;
  const frameW = width / unit, frameH = height / unit, safe = frameW - SAFE_MARGIN * 2;
  ctx.save();
  ctx.font = captionFont(style);
  const fontSize = Math.round(style.size * style.scale / 100);
  const lineHeight = fontSize * 1.12;
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const current = lines[lines.length - 1];
    if (current !== undefined && ctx.measureText(`${current} ${word}`).width <= safe) lines[lines.length - 1] = `${current} ${word}`;
    else lines.push(word);
  }
  const widths = lines.map((line) => ctx.measureText(line).width);
  ctx.restore();
  const blockW = Math.min(safe, Math.max(0, ...widths)), blockH = lines.length * lineHeight;
  const anchorX = frameW * style.x / 100;
  let left = style.align === "left" ? anchorX : style.align === "right" ? anchorX - blockW : anchorX - blockW / 2;
  left = Math.min(frameW - SAFE_MARGIN - blockW, Math.max(SAFE_MARGIN, left));
  let top = frameH * style.y / 100 - blockH / 2;
  top = Math.min(frameH - SAFE_MARGIN - blockH, Math.max(SAFE_MARGIN, top));
  return { unit, frameW, frameH, safe, fontSize, lineHeight, lines, widths, blockW, blockH, left, top };
}

/**
 * Draws one caption onto a canvas that represents the full video frame (any size; style units are scaled from 720 wide).
 * The editor preview and the exported file call this same function, so they render identically.
 */
export function drawCaption(ctx: CanvasRenderingContext2D, style: CaptionStyle, caption: ActiveCaption | null, width: number, height: number) {
  if (!caption?.text.trim()) return;
  const { unit, safe, fontSize, lineHeight, lines, widths, blockW, blockH, left, top } = captionLayout(ctx, style, caption.text, width, height);
  ctx.save();
  ctx.scale(unit, unit);
  ctx.font = captionFont(style);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const pad = style.background ? fontSize * 0.28 : 0;
  const pop = popScale(caption.since, caption.mode);
  const cx = left + blockW / 2, cy = top + blockH / 2;
  ctx.translate(cx, cy); ctx.scale(pop, pop); ctx.translate(-cx, -cy);
  if (style.background) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
    ctx.beginPath(); ctx.roundRect(left - pad, top - pad * 0.6, blockW + pad * 2, blockH + pad * 1.2, fontSize * 0.22); ctx.fill();
  }
  const angle = style.shadowAngle * Math.PI / 180;
  ctx.lineJoin = "round"; ctx.miterLimit = 2;
  lines.forEach((line, row) => {
    const lineW = widths[row] ?? 0, squeeze = Math.min(1, safe / Math.max(1, lineW)), drawnW = lineW * squeeze;
    const x = style.align === "left" ? left : style.align === "right" ? left + blockW - drawnW : left + (blockW - drawnW) / 2;
    const y = top + lineHeight * (row + 0.5);
    ctx.save();
    ctx.translate(x, y); ctx.scale(squeeze, 1);
    if (style.shadowOpacity > 0) {
      ctx.shadowColor = `rgba(0, 0, 0, ${style.shadowOpacity / 100})`;
      ctx.shadowBlur = style.shadowBlur * unit;
      ctx.shadowOffsetX = Math.cos(angle) * style.shadowDistance * unit;
      ctx.shadowOffsetY = Math.sin(angle) * style.shadowDistance * unit;
    }
    if (style.stroke > 0) { ctx.strokeStyle = "#000000"; ctx.lineWidth = style.stroke * 2; ctx.strokeText(line, 0, 0); ctx.shadowColor = "transparent"; }
    ctx.fillStyle = style.color;
    ctx.fillText(line, 0, 0);
    ctx.restore();
  });
  ctx.restore();
}

export interface WatermarkContent {
  /** Loaded uploaded image, or null while it loads / when none is set. */
  image: HTMLImageElement | null;
  text: string;
  colors: { text: string; stroke: string };
}

const TEXT_FONT = (px: number) => `700 ${px}px 'Chakra Petch', sans-serif`;

/** Rect of the mark on the 720-wide frame, or null when there is nothing to draw (image set but not loaded yet). */
export function watermarkLayout(ctx: CanvasRenderingContext2D, style: WatermarkStyle, mark: WatermarkContent, width: number, height: number): { rect: Rect; content: { width: number; height: number } } | null {
  const unit = width / 720, frameW = 720, frameH = height / unit;
  let content: { width: number; height: number };
  if (style.imagePath) {
    if (!mark.image?.naturalWidth) return null;
    content = imageContentSize(style, { width: mark.image.naturalWidth, height: mark.image.naturalHeight }, frameW);
  } else {
    if (!mark.text.trim()) return null;
    ctx.save(); ctx.font = TEXT_FONT(WATERMARK_TEXT_PX);
    content = { width: ctx.measureText(mark.text).width + 6, height: WATERMARK_TEXT_PX * 1.2 };
    ctx.restore();
  }
  return { rect: watermarkRect(style, content, frameW, frameH), content };
}

/** Draws the watermark (image or "@channel" text); used by both the editor preview and the export. */
export function drawWatermark(ctx: CanvasRenderingContext2D, style: WatermarkStyle, mark: WatermarkContent, width: number, height: number) {
  const layout = watermarkLayout(ctx, style, mark, width, height);
  if (!layout) return null;
  const { rect, content } = layout, unit = width / 720;
  ctx.save();
  ctx.scale(unit, unit);
  ctx.globalAlpha = style.opacity / 100;
  if (style.imagePath && mark.image) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(mark.image, rect.left, rect.top, rect.width, rect.height);
  } else {
    const k = rect.width / content.width;
    ctx.translate(rect.left + rect.width / 2, rect.top + rect.height / 2);
    ctx.scale(k, k);
    ctx.font = TEXT_FONT(WATERMARK_TEXT_PX);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.strokeStyle = mark.colors.stroke; ctx.lineWidth = 3; ctx.strokeText(mark.text, 0, 0);
    ctx.fillStyle = mark.colors.text; ctx.fillText(mark.text, 0, 0);
  }
  ctx.restore();
  return rect;
}
