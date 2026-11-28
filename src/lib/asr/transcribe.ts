import type { TranscriptCue } from "../transcript";
import { wordsToCues, type WindowChunk } from "./cues";

export const AUTO_TRANSCRIBE_MAX_SECONDS = 5 * 60;

/** Decodes the video's real audio track to 16 kHz mono in the browser. */
async function decodeAudio(source: Blob): Promise<Float32Array> {
  const bytes = await source.arrayBuffer();
  const context = new AudioContext();
  let decoded: AudioBuffer;
  try { decoded = await context.decodeAudioData(bytes); }
  catch { throw new Error("Não foi possível ler o áudio deste vídeo. Verifique se ele tem som em formato compatível."); }
  finally { void context.close(); }
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
  const node = offline.createBufferSource(); node.buffer = decoded; node.connect(offline.destination); node.start();
  return (await offline.startRendering()).getChannelData(0);
}

/** Runs Whisper Base locally (WebGPU, falling back to WASM) and returns real timed cues with per-word times. */
export async function transcribeVideo(source: Blob, duration: number, onStep: (step: string) => void, signal?: AbortSignal, forceWasm = false): Promise<{ cues: TranscriptCue[]; device: string }> {
  if (duration > AUTO_TRANSCRIBE_MAX_SECONDS + 1) throw new Error("A transcrição automática está liberada, por enquanto, para vídeos de até 5 minutos. Importe um SRT/VTT para vídeos maiores.");
  onStep("Extraindo o áudio do vídeo");
  const audio = await decodeAudio(source);
  const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  try {
    const windows = await new Promise<{ offset: number; windowEnd: number; chunks: WindowChunk[] }[]>((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new DOMException("Cancelado", "AbortError")));
      worker.onerror = (e) => reject(new Error(`Falha no processamento local: ${e.message}`));
      worker.onmessage = (e: MessageEvent) => {
        const m = e.data;
        if (m.type === "download") onStep(m.total ? `Baixando modelo de voz (uma vez): ${(m.loaded / 1048576).toFixed(0)} de ${(m.total / 1048576).toFixed(0)} MB` : "Baixando modelo de voz");
        else if (m.type === "retry") onStep(`Conexão interrompida; retomando o download do modelo (tentativa ${m.attempt} de ${m.attempts})`);
        else if (m.type === "ready") onStep(`Transcrevendo no seu computador (${m.device === "webgpu" ? "placa de vídeo" : "processador"})`);
        else if (m.type === "progress") onStep(`Transcrevendo: trecho ${m.done} de ${m.total}`);
        else if (m.type === "done") resolve(m.windows);
        else if (m.type === "error") reject(new Error(`A transcrição falhou: ${m.message}`));
      };
      worker.postMessage({ audio, forceWasm }, [audio.buffer]);
    });
    const cues = wordsToCues(windows, duration);
    if (!cues.length) throw new Error("Nenhuma fala foi reconhecida neste vídeo. Importe um SRT/VTT se ele tiver fala.");
    return { cues, device: forceWasm ? "wasm" : "auto" };
  } finally { worker.terminate(); }
}
