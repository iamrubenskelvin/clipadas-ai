import { zip } from "fflate";
import type { Clip } from "./clipadas";
import { fileStem } from "./clip-media";

/** Serial rendering reuses the editor exporter without running multiple encoders. */
export async function renderClipBatch(
  clips: Clip[],
  render: (clip: Clip, onProgress: (value: number) => void) => Promise<{ blob: Blob; extension: string }>,
  signal: AbortSignal,
  onProgress: (completed: number, total: number, percent: number) => void,
): Promise<Blob> {
  if (!clips.length) throw new Error("Nenhum corte disponível para exportar.");
  const files: Record<string, Uint8Array> = {};
  for (const [index, clip] of clips.entries()) {
    signal.throwIfAborted();
    onProgress(index, clips.length, 0);
    const output = await render(clip, (percent) => onProgress(index, clips.length, percent));
    signal.throwIfAborted();
    files[`${index + 1}-${fileStem(clip.title)}-9x16.${output.extension}`] = new Uint8Array(await output.blob.arrayBuffer());
    onProgress(index + 1, clips.length, 100);
  }
  signal.throwIfAborted();
  const archive = await new Promise<Uint8Array>((resolve, reject) => {
    const cancel = zip(files, { level: 0 }, (error, data) => {
      signal.removeEventListener("abort", abort);
      if (error) reject(error); else resolve(data);
    });
    const abort = () => { cancel(); reject(new DOMException("Cancelado", "AbortError")); };
    signal.addEventListener("abort", abort, { once: true });
  });
  signal.throwIfAborted();
  return new Blob([new Uint8Array(archive).buffer], { type: "application/zip" });
}