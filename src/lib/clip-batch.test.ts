import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { Blob as NativeBlob } from "node:buffer";
import { unzipSync } from "fflate";
import { renderClipBatch } from "./clip-batch";
import { selectionsToClips } from "./analysis";

beforeAll(() => vi.stubGlobal("Blob", NativeBlob));
afterAll(() => vi.unstubAllGlobals());

const clips = selectionsToClips([1, 2, 3, 4, 5, 6].map((id) => ({ startCueId: id, endCueId: id, title: "Mesmo título", reason: "Teste", relevance: 80, durationJustification: "Pergunta e resposta completas neste intervalo." })), [1, 2, 3, 4, 5, 6].map((id) => ({ id, start: (id - 1) * 10, end: id * 10, text: "Teste" })), 60);

it("renders every cut sequentially and gives identical titles unique ZIP filenames", async () => {
  let active = 0, maxActive = 0;
  const render = vi.fn(async () => {
    active++; maxActive = Math.max(maxActive, active);
    await Promise.resolve(); active--;
    return { blob: new Blob(["export fixture"]), extension: "mp4" };
  });
  const archive = await renderClipBatch(clips, render, new AbortController().signal, () => {});
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  expect(render).toHaveBeenCalledTimes(6);
  expect(maxActive).toBe(1);
  expect(Object.keys(files)).toEqual([1, 2, 3, 4, 5, 6].map((i) => `${i}-mesmo-titulo-9x16.mp4`));
});
it("cancels before rendering another cut", async () => {
  const abort = new AbortController();
  const render = vi.fn(async () => { abort.abort(); return { blob: new Blob(["fixture"]), extension: "mp4" }; });
  await expect(renderClipBatch(clips, render, abort.signal, () => {})).rejects.toThrow();
  expect(render).toHaveBeenCalledTimes(1);
});
it("does not deliver a falsely complete archive when one render fails", async () => {
  const render = vi.fn().mockResolvedValueOnce({ blob: new Blob(["fixture"]), extension: "mp4" }).mockRejectedValueOnce(new Error("Export failure"));
  await expect(renderClipBatch(clips, render, new AbortController().signal, () => {})).rejects.toThrow("Export failure");
  expect(render).toHaveBeenCalledTimes(2);
});