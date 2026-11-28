import { describe, expect, it } from "vitest";
import { DEFAULT_WATERMARK, heightPercentFor, imageContentSize, normalizeWatermarkStyle, watermarkFileError, watermarkRect, widthPercentFor } from "./watermark-style";
import { MARQVI_STYLE, normalizeCaptionStyle, withCaptionPosition } from "./caption-style";

const logo = { width: 400, height: 200 }; // 2:1 image

describe("watermark settings", () => {
  it("falls back to the centered @channel text mark and keeps values in range", () => {
    expect(normalizeWatermarkStyle(undefined)).toEqual(DEFAULT_WATERMARK);
    const s = normalizeWatermarkStyle({ opacity: 500, scale: 1, anchor: "middle", x: -20, imagePath: "" });
    expect(s.opacity).toBe(100); expect(s.scale).toBe(25); expect(s.anchor).toBe("free"); expect(s.x).toBe(0); expect(s.imagePath).toBeNull();
  });
  it("removing the image clears its name", () => {
    expect(normalizeWatermarkStyle({ imagePath: null, imageName: "logo.png" }, { ...DEFAULT_WATERMARK, imagePath: "u/watermarks/a.png", imageName: "logo.png" })).toMatchObject({ imagePath: null, imageName: "" });
  });
  it("accepts PNG/JPG/WEBP/GIF up to 5 MB only", () => {
    expect(watermarkFileError({ type: "image/png", size: 1000 })).toBeNull();
    expect(watermarkFileError({ type: "image/svg+xml", size: 1000 })).not.toBeNull();
    expect(watermarkFileError({ type: "image/png", size: 5 * 1024 * 1024 + 1 })).not.toBeNull();
  });
});

describe("watermark placement on the 720 × 1280 frame", () => {
  it("never distorts the image: height follows its own proportions at any width and scale", () => {
    const style = { ...DEFAULT_WATERMARK, imagePath: "x", width: 40, scale: 150 };
    const rect = watermarkRect(style, imageContentSize(style, logo));
    expect(rect.width / rect.height).toBeCloseTo(2, 6);
    expect(rect.width).toBeCloseTo(720 * 0.4 * 1.5, 6);
  });
  it("corner shortcuts sit exactly the chosen distance from the edges", () => {
    const content = { width: 200, height: 100 };
    expect(watermarkRect({ ...DEFAULT_WATERMARK, anchor: "top-left", margin: 32 }, content)).toEqual({ left: 32, top: 32, width: 200, height: 100 });
    expect(watermarkRect({ ...DEFAULT_WATERMARK, anchor: "bottom-right", margin: 20 }, content)).toEqual({ left: 500, top: 1160, width: 200, height: 100 });
  });
  it("free position is the center of the mark, in percent of the frame", () => {
    const r = watermarkRect({ ...DEFAULT_WATERMARK, x: 25, y: 75 }, { width: 100, height: 50 });
    expect(r.left + r.width / 2).toBe(180); expect(r.top + r.height / 2).toBe(960);
  });
  it("stays fully inside the frame when dragged past an edge or made bigger than the frame", () => {
    const r = watermarkRect({ ...DEFAULT_WATERMARK, x: 100, y: 0 }, { width: 200, height: 100 });
    expect(r.left).toBe(520); expect(r.top).toBe(0);
    const big = watermarkRect({ ...DEFAULT_WATERMARK, scale: 200 }, { width: 720, height: 360 });
    expect(big.width).toBe(720); expect(big.height).toBe(360); expect(big.left).toBe(0);
  });
  it("height and width controls convert into each other proportionally", () => {
    expect(widthPercentFor(heightPercentFor(30, logo), logo)).toBeCloseTo(30, 6);
    expect(heightPercentFor(50, logo)).toBeCloseTo(50 * 720 / 1280 / 2, 6);
  });
});

describe("caption position", () => {
  it("apply/save position copies only position and size, never colors or font", () => {
    const white = normalizeCaptionStyle({ ...MARQVI_STYLE, color: "#FFFFFF", font: "Anton" });
    const moved = { ...MARQVI_STYLE, x: 30, y: 20, size: 100, scale: 120, align: "left" as const };
    expect(withCaptionPosition(white, moved)).toMatchObject({ color: "#FFFFFF", font: "Anton", x: 30, y: 20, size: 100, scale: 120, align: "left" });
  });
});
