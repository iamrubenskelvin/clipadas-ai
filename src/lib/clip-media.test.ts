import { describe, expect, it } from "vitest";
import { captionFrame, trimError, VIDEO_WIDTH, VIDEO_HEIGHT, videoFormat } from "./clip-media";
import { clampWatermark } from "./clipadas";
describe("preserved video editing rules", () => {
  it("keeps real 720 by 1280 vertical output", () => { expect(VIDEO_WIDTH).toBe(720); expect(VIDEO_HEIGHT).toBe(1280); expect(VIDEO_WIDTH / VIDEO_HEIGHT).toBe(9 / 16); });
  it("keeps cuts between five and 180 seconds", () => { expect(trimError(0, 4.99)).not.toBeNull(); expect(trimError(0, 5)).toBeNull(); expect(trimError(0, 180)).toBeNull(); expect(trimError(0, 180.01)).not.toBeNull(); });
  it("does not trim beyond the source", () => { expect(trimError(2, 9, 8)).not.toBeNull(); });
  it("keeps watermark opacity between 60 and 80 percent", () => { expect(clampWatermark(0)).toBe(60); expect(clampWatermark(100)).toBe(80); expect(clampWatermark(70)).toBe(70); });
  it("shows captions only at their actual source times", () => { const cues = [{ id: 1, start: 2.25, end: 5, text: "Fala real" }]; expect(captionFrame([], 0, cues, 2.25).words).toEqual(["Fala", "real"]); expect(captionFrame([], 3, cues, 2.25).words).toEqual([]); });
  it("returns the real container format", () => { expect(videoFormat((type) => type === "video/webm")).toEqual({ mime: "video/webm", extension: "webm" }); });
});