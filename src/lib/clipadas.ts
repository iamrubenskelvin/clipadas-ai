export type Platform = "youtube";
export type Sensitivity = "padrao" | "risadas" | "tensos";
export type Social = "tiktok" | "reels" | "shorts";
export type ClipStatus = "pending" | "scheduled" | "published";

export const PRIME_TIMES = ["09:00", "13:30", "17:30", "20:00"] as const;
export const WATERMARK_MIN = 60;
export const WATERMARK_MAX = 80;
export const WATERMARK_DEFAULT = 70;

export const DAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export interface Clip {
  id: string;
  title: string;
  caption: string;
  hashtags: string;
  subtitle: string[];
  reason: string;
  /** AI's subjective editorial relevance (0–100); older clips have no score. */
  relevance?: number;
  captions: import("./transcript").TranscriptCue[];
  start: number;
  end: number;
  socials: Social[];
  slot: string | null; // ISO
  status: ClipStatus;
  watermark: number;
  thumb: number;
  kind: "engracado" | "serio" | "tenso";
  /** Caption look for this clip; absent means the owner's saved default (MARQVI until changed). */
  captionStyle?: import("./caption-style").CaptionStyle;
  /** Watermark image/position/size for this clip; absent means the owner's saved default (or the "@channel" text). */
  watermarkStyle?: import("./watermark-style").WatermarkStyle;
  /** Swear-word censoring (masked captions, muted words). Absent means off, so older projects stay uncensored. */
  censor?: boolean;
}

export interface Session {
  platform: Platform;
  url: string;
  channel: string;
  sensitivity: Sensitivity;
  isLive: boolean;
}

export function clampWatermark(v: number) {
  return Math.min(WATERMARK_MAX, Math.max(WATERMARK_MIN, Math.round(v)));
}

export interface DetectResult {
  platform: Platform;
  channel: string;
  isLive: boolean;
}

export function detectStream(raw: string): DetectResult | null {
  const id = youtubeVideoId(raw);
  return id ? { platform: "youtube", channel: "", isLive: false } : null;
}

export function youtubeVideoId(raw: string): string | null {
  try {
    const value = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
    const parts = url.pathname.split("/").filter(Boolean);
    let id: string | null = null;
    if (host === "youtu.be" && parts.length === 1) id = parts[0] ?? null;
    if (host === "youtube.com") {
      if (url.pathname === "/watch") id = url.searchParams.get("v");
      else if ((parts[0] === "shorts" || parts[0] === "embed") && parts.length === 2) id = parts[1] ?? null;
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch { return null; }
}

export const YOUTUBE_ACCESS_MESSAGE = "Não foi possível acessar o arquivo deste vídeo pelo link. Baixe ou utilize uma cópia autorizada e envie pelo botão de upload.";

export function slotDate(day: Date, time: string) {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
}

/** Prime-time slots for the next `days` days, starting today. */
export function upcomingSlots(now: Date, days = 7) {
  const out: Date[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(now);
    day.setDate(now.getDate() + i);
    for (const t of PRIME_TIMES) out.push(slotDate(day, t));
  }
  return out;
}

export function nextFreeSlot(now: Date, taken: (string | null)[], days = 14): Date | null {
  const set = new Set(taken.filter(Boolean) as string[]);
  for (const d of upcomingSlots(now, days)) {
    if (d.getTime() > now.getTime() && !set.has(d.toISOString())) return d;
  }
  return null;
}

export function localDateTime(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseLocalSlot(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime()) || localDateTime(d.toISOString()) !== value) return null;
  return d.toISOString();
}

export function scheduleError(slot: string | null, socials: Social[], now: Date, taken: (string | null)[]) {
  if (!slot || !Number.isFinite(new Date(slot).getTime())) return "Escolha a data e o horário.";
  if (new Date(slot).getTime() <= now.getTime()) return "Escolha um horário futuro.";
  if (taken.includes(slot)) return "Este horário já está reservado para outro clipe.";
  if (socials.length === 0) return "Escolha pelo menos uma rede social como destino.";
  return null;
}

/** Demo records have never been delivered to a provider. */
export function normalizeDemoClips(clips: Clip[]): Clip[] {
  return clips.map((clip) => clip.status === "published" ? { ...clip, status: "scheduled" } : clip);
}

export function formatSlot(iso: string, now = new Date()) {
  const d = new Date(iso);
  const time = d.toTimeString().slice(0, 5);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const that = new Date(d);
  that.setHours(0, 0, 0, 0);
  const diff = Math.round((that.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return `Hoje às ${time}`;
  if (diff === 1) return `Amanhã às ${time}`;
  return `${DAY_SHORT[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} às ${time}`;
}

export function fmtTime(sec: number) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, "0");
  const rr = String(r).padStart(2, "0");
  return h ? `${h}:${mm}:${rr}` : `${mm}:${rr}`;
}

export function parseTime(v: string): number | null {
  const p = v.trim().split(":").map((x) => Number(x));
  if (!p.length || p.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return p.reduce((acc, n) => acc * 60 + n, 0);
}

