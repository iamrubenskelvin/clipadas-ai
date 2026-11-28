import type { Clip, Social } from "./clipadas";

/** Local civil day after the live ended, independent of UTC offset and DST. */
export function distributeAfterLive(clips: readonly Clip[], liveEndedAt: Date): Clip[] {
  if (!Number.isFinite(liveEndedAt.getTime())) throw new Error("Data da live inválida.");
  const pending = clips.filter((clip) => clip.status === "pending").sort((a, b) => a.start - b.start);
  const slots = new Map<string, string>();
  const taken = new Set(clips.filter((clip) => clip.status !== "pending").map((clip) => clip.slot));
  for (let index = 0; index < pending.length; index++) {
    const clip = pending[index]; if (!clip) continue;
    // Spread all pending cuts between 09:00 and 21:00 on the same following day.
    let minute = 9 * 60 + Math.floor(index * 12 * 60 / Math.max(1, pending.length));
    const day = new Date(liveEndedAt); day.setDate(day.getDate() + 1); day.setHours(0, minute, 0, 0);
    while (taken.has(day.toISOString())) { minute++; day.setHours(0, minute, 0, 0); }
    if (minute >= 24 * 60) throw new Error("Não há horários disponíveis no dia seguinte.");
    slots.set(clip.id, day.toISOString()); taken.add(day.toISOString());
  }
  return clips.map((clip) => { const slot = slots.get(clip.id); return slot ? { ...clip, slot, status: "scheduled", socials: clip.socials.length ? clip.socials : ["shorts" as Social] } : { ...clip }; });
}