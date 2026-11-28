import { Link } from "@tanstack/react-router";

export function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2 shrink-0">
      <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-pink to-cyan" />
      <span className="font-display font-bold text-[17px] tracking-wide">
        CLIPADAS<span className="text-cyan">.AI</span>
      </span>
    </Link>
  );
}

export function KickIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M3 2h6v5h2V5h2V3h2V2h6v7h-2v2h-2v2h2v2h2v7h-6v-1h-2v-2h-2v-2H9v5H3z" />
    </svg>
  );
}
