/// <reference lib="webworker" />
import { pipeline, env, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import { retryOnNetworkFailure } from "./retry";

env.allowLocalModels = false;
// "_timestamped" export includes the cross-attention outputs Whisper needs for real word-level alignment.
const MODEL = "onnx-community/whisper-base_timestamped";
const WINDOW = 30, RATE = 16000;
let asr: AutomaticSpeechRecognitionPipeline | null = null, device: "webgpu" | "wasm" = "wasm";

async function load(forceWasm: boolean) {
  if (asr) return;
  const gpu = !forceWasm && "gpu" in navigator && !!(await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
  device = gpu ? "webgpu" : "wasm";
  const files = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== "progress" || !p.file) return;
    files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
    let loaded = 0, total = 0; for (const f of files.values()) { loaded += f.loaded; total += f.total; }
    postMessage({ type: "download", loaded, total });
  };
  // Files already downloaded stay in the browser cache, so a retry only fetches what the dropped connection cut.
  asr = await retryOnNetworkFailure(() => pipeline("automatic-speech-recognition", MODEL, gpu
    ? { device: "webgpu", dtype: { encoder_model: "fp32", decoder_model_merged: "q4" }, progress_callback }
    : { device: "wasm", dtype: "q8", progress_callback }) as Promise<AutomaticSpeechRecognitionPipeline>,
    (attempt, attempts) => postMessage({ type: "retry", attempt, attempts }),
    { giveUp: (real) => `a conexão caiu durante o download do modelo de voz (${real}). Verifique a internet e tente de novo; a parte já baixada fica guardada.` });
}

self.onmessage = async (event: MessageEvent<{ audio: Float32Array; forceWasm?: boolean }>) => {
  try {
    await load(!!event.data.forceWasm);
    postMessage({ type: "ready", device });
    const audio = event.data.audio, step = WINDOW * RATE, total = Math.ceil(audio.length / step);
    const windows = [];
    for (let i = 0; i < total; i++) {
      const slice = audio.subarray(i * step, Math.min((i + 1) * step, audio.length));
      const out = await asr!(slice, { language: "portuguese", task: "transcribe", return_timestamps: "word" }) as { chunks?: { text: string; timestamp: [number, number | null] }[] };
      windows.push({ offset: i * WINDOW, windowEnd: i * WINDOW + slice.length / RATE, chunks: out.chunks ?? [] });
      postMessage({ type: "progress", done: i + 1, total });
    }
    postMessage({ type: "done", windows, device });
  } catch (failure) {
    postMessage({ type: "error", message: failure instanceof Error ? failure.message : String(failure) });
  }
};
