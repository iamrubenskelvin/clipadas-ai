import { afterEach, describe, expect, it, vi } from "vitest";
import { MARQVI_STYLE } from "./caption-style";
import { DEFAULT_WATERMARK } from "./watermark-style";
import type { Clip } from "./clipadas";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { applyAnalysis, clipCaptionStyle, clipWatermarkStyle, resetStore, setState } from "./clipadas-store";

const clip: Clip = { id: "test", title: "test", caption: "", hashtags: "", subtitle: [], reason: "", captions: [], start: 0, end: 8, socials: [], slot: null, status: "pending", watermark: 70, thumb: 0, kind: "serio" };
afterEach(resetStore);
describe("future-project overlay defaults", () => {
  it("newly generated clips snapshot the saved caption position and watermark settings", () => {
    setState((s) => ({ ...s, captionDefault: { ...MARQVI_STYLE, x: 35, y: 65 }, watermarkDefault: { ...DEFAULT_WATERMARK, width: 40, opacity: 45 } }));
    applyAnalysis([clip]);
    setState((s) => { expect(s.clips[0]?.captionStyle).toMatchObject({ x: 35, y: 65 }); expect(s.clips[0]?.watermarkStyle).toMatchObject({ width: 40, opacity: 45 }); return s; });
  });
  it("changing future defaults does not move already resolved overlays", () => {
    setState((s) => ({ ...s, captionDefault: { ...MARQVI_STYLE, x: 35, y: 65 }, watermarkDefault: { ...DEFAULT_WATERMARK, opacity: 45 } }));
    applyAnalysis([clip]);
    setState((s) => {
      const saved = s.clips[0]; if (!saved) throw Error("Missing generated clip");
      expect(clipCaptionStyle(saved, { ...MARQVI_STYLE, x: 80, y: 80 })).toMatchObject({ x: 35, y: 65 });
      expect(clipWatermarkStyle(saved, { ...DEFAULT_WATERMARK, opacity: 90 }).opacity).toBe(45);
      return s;
    });
  });
});
