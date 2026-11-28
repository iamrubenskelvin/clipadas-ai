import { useEffect, useState } from "react";

/** Keeps a typing draft, so limits do not prevent entering multi-digit values. */
export function NumberField({ label, value, min, max, unit, disabled, onChange }: { label: string; value: number; min: number; max: number; unit: string; disabled: boolean; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState(String(Math.round(value * 10) / 10));
  useEffect(() => { setDraft(String(Math.round(value * 10) / 10)); }, [value]);
  const commit = () => {
    const n = Number(draft);
    if (!draft.trim() || !Number.isFinite(n)) { setDraft(String(Math.round(value * 10) / 10)); return; }
    const next = Math.min(max, Math.max(min, n));
    setDraft(String(Math.round(next * 10) / 10)); onChange(next);
  };
  return <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
    <span className="min-w-0 flex-1">{label}</span>
    <input type="number" inputMode="decimal" aria-label={label} min={min} max={max} step={0.1} value={draft} disabled={disabled}
      onChange={(e) => { const text = e.target.value; setDraft(text); const n = Number(text); if (text !== "" && Number.isFinite(n) && n >= min && n <= max) onChange(n); }}
      onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
      className="w-16 h-8 px-2 rounded-lg border border-edge bg-background text-foreground text-[12px] font-mono" />
    <span className="w-3">{unit}</span>
  </label>;
}
