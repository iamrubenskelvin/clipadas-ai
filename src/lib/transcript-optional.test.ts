import { describe, expect, it } from "vitest";
import { hasTranscript, parseTranscript } from "./transcript";

describe("optional transcript", () => {
  it("a project without SRT/VTT cannot be analyzed", () => { expect(hasTranscript([])).toBe(false); });
  it("an imported SRT enables analysis", () => { expect(hasTranscript(parseTranscript("1\n00:00:01,000 --> 00:00:03,000\nFala real.", 10))).toBe(true); });
});
