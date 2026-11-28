/** Watermark look; positions are percentages of the 720 × 1280 frame, margin is pixels on that frame. */
export type WatermarkAnchor = "free" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
export interface WatermarkStyle {
  /** Private storage path of the owner's uploaded image; null shows the "@channel" text mark. */
  imagePath: string | null;
  imageName: string;
  /** Image width as % of the frame width at 100 % scale; height always follows the image's own proportions. */
  width: number;
  scale: number;
  opacity: number;
  anchor: WatermarkAnchor;
  /** Center of the mark when anchor is "free". */
  x: number;
  y: number;
  /** Distance from the frame edges when anchored to a corner. */
  margin: number;
}

export const WATERMARK_LIMITS = {
  width: [5, 100], scale: [25, 200], opacity: [5, 100], x: [0, 100], y: [0, 100], margin: [0, 200],
} as const satisfies Record<string, readonly [number, number]>;

export const WATERMARK_ANCHORS: readonly WatermarkAnchor[] = ["free", "top-left", "top-right", "bottom-left", "bottom-right"];
export const DEFAULT_WATERMARK: WatermarkStyle = { imagePath: null, imageName: "", width: 30, scale: 100, opacity: 70, anchor: "free", x: 50, y: 50, margin: 32 };

export const WATERMARK_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const WATERMARK_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** Text mark size on the 720-wide frame at 100 % scale (the original export size). */
export const WATERMARK_TEXT_PX = 60;

const clamp = (value: unknown, [min, max]: readonly [number, number], fallback: number) => {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
};

/** Accepts stored/unknown data and always returns a complete, in-range watermark style. */
export function normalizeWatermarkStyle(raw: unknown, base: WatermarkStyle = DEFAULT_WATERMARK): WatermarkStyle {
  const v = raw && typeof raw === "object" ? raw as Partial<Record<keyof WatermarkStyle, unknown>> : {};
  const imagePath = v.imagePath === null ? null : typeof v.imagePath === "string" && v.imagePath.trim() ? v.imagePath : base.imagePath;
  return {
    imagePath,
    imageName: imagePath ? (typeof v.imageName === "string" ? v.imageName : base.imageName) : "",
    width: clamp(v.width, WATERMARK_LIMITS.width, base.width), scale: clamp(v.scale, WATERMARK_LIMITS.scale, base.scale),
    opacity: clamp(v.opacity, WATERMARK_LIMITS.opacity, base.opacity),
    anchor: WATERMARK_ANCHORS.includes(v.anchor as WatermarkAnchor) ? v.anchor as WatermarkAnchor : base.anchor,
    x: clamp(v.x, WATERMARK_LIMITS.x, base.x), y: clamp(v.y, WATERMARK_LIMITS.y, base.y), margin: clamp(v.margin, WATERMARK_LIMITS.margin, base.margin),
  };
}

export interface Rect { left: number; top: number; width: number; height: number }

/**
 * Where the mark lands on the frame. `content` is its size at 100 % scale; the result keeps that aspect ratio,
 * never exceeds the frame and always lies fully inside it.
 */
export function watermarkRect(style: WatermarkStyle, content: { width: number; height: number }, frameW = 720, frameH = 1280): Rect {
  let width = Math.max(1, content.width) * style.scale / 100, height = Math.max(1, content.height) * style.scale / 100;
  const fit = Math.min(1, frameW / width, frameH / height);
  width *= fit; height *= fit;
  let left: number, top: number;
  if (style.anchor === "free") { left = frameW * style.x / 100 - width / 2; top = frameH * style.y / 100 - height / 2; }
  else {
    left = style.anchor.endsWith("left") ? style.margin : frameW - style.margin - width;
    top = style.anchor.startsWith("top") ? style.margin : frameH - style.margin - height;
  }
  left = Math.min(frameW - width, Math.max(0, left));
  top = Math.min(frameH - height, Math.max(0, top));
  return { left, top, width, height };
}

/** Image size on the frame at 100 % scale: chosen width, height from the image's own proportions (never distorted). */
export function imageContentSize(style: WatermarkStyle, natural: { width: number; height: number }, frameW = 720) {
  const width = frameW * style.width / 100;
  return { width, height: width * natural.height / Math.max(1, natural.width) };
}

/** Height (% of frame height) that matches a width (% of frame width) for an image, and back. */
export function heightPercentFor(widthPct: number, natural: { width: number; height: number }, frameW = 720, frameH = 1280) {
  return widthPct * frameW / frameH * natural.height / Math.max(1, natural.width);
}
export function widthPercentFor(heightPct: number, natural: { width: number; height: number }, frameW = 720, frameH = 1280) {
  return heightPct * frameH / frameW * natural.width / Math.max(1, natural.height);
}

export function watermarkFileError(file: { type: string; size: number }): string | null {
  if (!(WATERMARK_IMAGE_TYPES as readonly string[]).includes(file.type)) return "Envie uma imagem PNG, JPG, WEBP ou GIF.";
  if (file.size > WATERMARK_IMAGE_MAX_BYTES) return "A imagem precisa ter no máximo 5 MB.";
  return null;
}
