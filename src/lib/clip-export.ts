import type { Clip } from "./clipadas";
import { VIDEO_WIDTH, VIDEO_HEIGHT, FRAME_RATE, trimError, videoFormat } from "./clip-media";
import { activeCaption, type CaptionStyle } from "./caption-style";
import { drawCaption, drawWatermark, loadCaptionFont } from "./caption-render";
import type { WatermarkStyle } from "./watermark-style";
import { MUTE_FADE, profanityIntervals } from "./profanity";

interface ExportOptions {
  clip: Clip;
  channel: string;
  style: CaptionStyle;
  watermark: WatermarkStyle;
  /** Decoded uploaded watermark image; required when the watermark style points to an image. */
  watermarkImage: HTMLImageElement | null;
  sourceUrl?: string | undefined;
  signal: AbortSignal;
  onProgress: (progress: number) => void;
}

function cover(ctx: CanvasRenderingContext2D, media: HTMLImageElement | HTMLVideoElement, y: number, height: number) {
  const sw = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const sh = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  const scale = Math.max(VIDEO_WIDTH / sw, height / sh);
  const cropW = VIDEO_WIDTH / scale;
  const cropH = height / scale;
  ctx.drawImage(media, (sw - cropW) / 2, (sh - cropH) / 2, cropW, cropH, 0, y, VIDEO_WIDTH, height);
}

function overlay(ctx: CanvasRenderingContext2D, clip: Clip, channel: string, time: number, colors: { text: string; stroke: string }, style: CaptionStyle, watermark: WatermarkStyle, watermarkImage: HTMLImageElement | null) {
  drawWatermark(ctx, watermark, { image: watermarkImage, text: `@${channel}`, colors }, VIDEO_WIDTH, VIDEO_HEIGHT);
  drawCaption(ctx, style, activeCaption(clip.captions, clip.start + time, clip.censor === true), VIDEO_WIDTH, VIDEO_HEIGHT);
}

/** Schedules the mutes on the audio clock, aligned to the video position at playback start. */
function scheduleMutes(audio: AudioContext, gain: GainNode, intervals: { start: number; end: number }[], videoTime: number) {
  const now = audio.currentTime, at = (source: number) => now + source - videoTime;
  gain.gain.setValueAtTime(1, now);
  for (const { start, end } of intervals) {
    if (end <= videoTime) continue;
    const s = Math.max(now, at(start)), e = Math.max(s, at(end));
    gain.gain.setValueAtTime(1, Math.max(now, s - MUTE_FADE));
    gain.gain.linearRampToValueAtTime(0, s);
    gain.gain.setValueAtTime(0, e);
    gain.gain.linearRampToValueAtTime(1, e + MUTE_FADE);
  }
}

export async function renderClip(options: ExportOptions): Promise<{ blob: Blob; extension: string }> {
  const { clip, channel, style, watermark, watermarkImage, sourceUrl, signal, onProgress } = options;
  if (!sourceUrl) throw new Error("Envie um vídeo real antes de exportar. Nenhum arquivo de demonstração será gerado.");
  if (watermark.imagePath && !watermarkImage?.naturalWidth) throw new Error("A imagem da marca-d'água ainda não carregou. Aguarde alguns segundos e tente novamente.");
  const error = trimError(clip.start, clip.end);
  if (error) throw new Error(error);
  if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) throw new Error("Este navegador não exporta vídeos. Tente Chrome, Edge ou Safari atualizado.");
  const format = videoFormat((type) => MediaRecorder.isTypeSupported(type));
  if (!format) throw new Error("Nenhum formato de vídeo compatível neste navegador.");
  const canvas = document.createElement("canvas");
  canvas.width = VIDEO_WIDTH; canvas.height = VIDEO_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível preparar o vídeo.");
  await document.fonts.ready;
  await loadCaptionFont(style);
  try { await document.fonts.load("700 60px 'Chakra Petch'", "@"); } catch { /* fallback face */ }
  const theme = getComputedStyle(document.documentElement);
  const colors = { text: theme.getPropertyValue("--foreground").trim(), stroke: theme.getPropertyValue("--ink").trim() };
  let video: HTMLVideoElement | undefined;
  let audio: AudioContext | undefined;
  let gain: GainNode | undefined;
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let raf = 0;
  let timeout = 0;
  let abort: (() => void) | undefined;
  try {
    if (sourceUrl) {
      video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.preload = "auto"; video.playsInline = true; video.muted = true;
      const loaded = new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("O carregamento do vídeo demorou demais.")), 15000);
        video?.addEventListener("loadeddata", () => { clearTimeout(timer); resolve(); }, { once: true });
        video?.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Não foi possível ler este vídeo.")); }, { once: true });
      });
      video.src = sourceUrl;
      await loaded;
      const invalid = trimError(clip.start, clip.end, video.duration);
      if (invalid) throw new Error(invalid);
      if (clip.start > 0) {
        const seek = new Promise<void>((resolve) => video?.addEventListener("seeked", () => resolve(), { once: true }));
        video.currentTime = clip.start;
        await seek;
      }
    }
    signal.throwIfAborted();
    const draw = (time: number) => {
      if (video) cover(ctx, video, 0, VIDEO_HEIGHT);
      overlay(ctx, clip, channel, time, colors, style, watermark, watermarkImage);
    };
    draw(0);
    stream = canvas.captureStream(FRAME_RATE);
    if (video) {
      audio = new AudioContext();
      const source = audio.createMediaElementSource(video);
      const destination = audio.createMediaStreamDestination();
      // Censoring silences only each swear word's exact Whisper interval (short fades, no beep); otherwise the gain stays at 1.
      gain = audio.createGain();
      source.connect(gain).connect(destination);
      video.muted = false;
      for (const track of destination.stream.getAudioTracks()) stream.addTrack(track);
      await audio.resume();
    }
    recorder = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 4_000_000 });
    const chunks: Blob[] = [];
    const duration = clip.end - clip.start;
    const recorded = new Promise<Blob>((resolve, reject) => {
      const stop = () => { if (recorder?.state === "recording") recorder.stop(); };
      abort = () => { stop(); reject(new DOMException("Cancelado", "AbortError")); };
      signal.addEventListener("abort", abort, { once: true });
      recorder?.addEventListener("dataavailable", (event) => { if (event.data.size) chunks.push(event.data); });
      recorder?.addEventListener("error", () => reject(new Error("A gravação falhou. Tente novamente.")));
      recorder?.addEventListener("stop", () => {
        const blob = new Blob(chunks, { type: format.mime.split(";")[0] ?? "video/webm" });
        if (blob.size) resolve(blob); else reject(new Error("O arquivo de vídeo ficou vazio."));
      });
      recorder?.start(250);
      let started = performance.now();
      const frame = () => {
        if (signal.aborted) return;
        const elapsed = Math.max(0, (video?.currentTime ?? clip.start) - clip.start);
        draw(Math.min(duration, elapsed));
        onProgress(Math.min(99, Math.round(elapsed / duration * 100)));
        if (elapsed >= duration || (video?.ended)) { stop(); return; }
        raf = requestAnimationFrame(frame);
      };
      const begin = () => {
        started = performance.now();
        if (audio && gain && video && clip.censor === true) scheduleMutes(audio, gain, profanityIntervals(clip.captions, clip.start, clip.end), video.currentTime);
        raf = requestAnimationFrame(frame);
        timeout = window.setTimeout(() => { stop(); reject(new Error("A exportação demorou demais. Mantenha esta aba aberta e tente novamente.")); }, (duration + 30) * 1000);
      };
      if (video) void video.play().then(begin).catch(() => { stop(); reject(new Error("O navegador bloqueou a reprodução para exportar.")); });
      else begin();
    });
    const blob = await recorded;
    signal.throwIfAborted();
    onProgress(100);
    return { blob, extension: format.extension };
  } finally {
    cancelAnimationFrame(raf); clearTimeout(timeout);
    if (abort) signal.removeEventListener("abort", abort);
    if (recorder?.state === "recording") recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    video?.pause(); video?.removeAttribute("src"); video?.load();
    if (audio) void audio.close();
  }
}