import type { ReactNode } from "react";
import { isLoose, type LockState } from "./proof";

/** Same-origin logo: the real one when a listing has it, a generated tile when none does, so an image never breaks. */
export const logoSrc = (address: string, symbol?: string | null) => `/api/logo/${address}${symbol ? `?s=${encodeURIComponent([...symbol].slice(0, 3).join(""))}` : ""}`;

export function TokenIcon({ address, symbol, size = 40, eager = false, className = "" }: { address: string; symbol?: string | null; size?: number; eager?: boolean; className?: string }) {
  return (
    <img src={logoSrc(address, symbol)} alt="" width={size} height={size} loading={eager ? "eager" : "lazy"} decoding="async" className={`shrink-0 bg-raised object-cover ${className}`} style={{ width: size, height: size, borderRadius: size * 0.22 }} />
  );
}

/** Two overlapping logos for a liquidity pair. */
export function PairIcon({ a, b, size = 32 }: { a: { address: string; symbol: string }; b: { address: string; symbol: string }; size?: number }) {
  return (
    <span className="flex shrink-0">
      <TokenIcon address={a.address} symbol={a.symbol} size={size} />
      <TokenIcon address={b.address} symbol={b.symbol} size={size} className="-ml-2 ring-2 ring-panel" />
    </span>
  );
}

/** What opens the lock decides the colour. */
export type LockKind = "quantum" | "wallet" | "none" | "unknown";
export const TONE: Record<LockKind, string> = { quantum: "#8cd4ff", wallet: "#c6ccd4", none: "#a0a8b1", unknown: "#868e97" };
/** A share seen free to sell. */
export const LOOSE = "#f4587c";
/** Degrees the shackle swings open. A lock that holds is shut, however small its share: the number and the bar say how much. */
export const SWING: Record<LockState, number> = { locked: 0, partly_locked: 0, not_locked: -34, unavailable: 0 };
export const SHACKLE = "M24 70 V36 a26 26 0 0 1 52 0 V70";

/** What is known of a supply: behind a post-quantum key, behind a wallet key, and free in the wallets that were read. */
export type Parts = { quantum: number; wallet: number; free: number | null };

/** The padlock's body, cut like the supply bar beside it: free at the bottom, then the wallet key, then the post-quantum key. */
export function bodyFill(kind: LockKind, parts?: Parts): string {
  const free = isLoose(parts?.free ?? null) ? parts!.free! : 0;
  const total = parts ? parts.quantum + parts.wallet + free : 0;
  if (!parts || !total) return TONE[kind];
  const [a, b] = [(free / total) * 100, ((free + parts.wallet) / total) * 100];
  return `linear-gradient(0deg, ${LOOSE} 0%, ${LOOSE} ${a}%, ${TONE.wallet} ${a}%, ${TONE.wallet} ${b}%, ${TONE.quantum} ${b}%, ${TONE.quantum} 100%)`;
}

/** The token's own logo as the body of a padlock. Without a token yet, whatever empty says. */
export function LockedToken({ address, symbol, kind, state, size, empty = "?", parts }: { address: string | null; symbol?: string | null; kind: LockKind; state: LockState; size: number; empty?: ReactNode; parts?: Parts }) {
  return (
    <span aria-hidden="true" className="relative block shrink-0" style={{ width: size, height: size * 1.5 }}>
      <svg viewBox="0 0 100 100" width={size} height={size} className="absolute top-0 left-0 overflow-visible">
        <g style={{ transform: `rotate(${SWING[state]}deg)` }} className="shackle">
          <path d={SHACKLE} fill="none" stroke={TONE[kind]} strokeWidth="11" strokeLinecap="round" strokeDasharray={state === "unavailable" ? "2 17" : undefined} />
        </g>
      </svg>
      <span className="absolute bottom-0 left-0 block overflow-hidden" style={{ width: size, height: size, borderRadius: size * 0.22, padding: Math.max(2, size * 0.035), background: bodyFill(kind, parts) }}>
        <span className="block h-full w-full overflow-hidden bg-panel" style={{ borderRadius: size * 0.19 }}>
        {address ? <TokenIcon address={address} symbol={symbol} size={size} eager className="!h-full !w-full !rounded-none" /> : <span className="grid h-full w-full place-items-center text-ink-3" style={{ fontSize: size * 0.34 }}>{empty}</span>}
        </span>
      </span>
    </span>
  );
}
