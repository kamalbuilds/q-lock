export type LockState = "locked" | "partly_locked" | "not_locked" | "unavailable";

/** What the lockers say about a token. Pages render whatever they are given and never invent a lock. */
export type LockStatus =
  | { state: "locked" | "partly_locked"; lockedPercent: number; unlocksAt: string | null }
  | { state: "not_locked"; note?: string }
  | { state: "unavailable"; reason: string };

/** Below this share of supply a token's locks are dust: anyone can lock a few tokens, so it must not read as a commitment. */
export const MIN_PERCENT = 1;
/** From this share of supply the card says Locked. Between MIN_PERCENT and this it says Partly locked. */
export const FULL_PERCENT = 50;
/** A lock this close to opening is not a commitment either. */
export const MIN_DAYS = 7;

export const nowSec = () => BigInt(Math.floor(Date.now() / 1000));

export type LockLike = { amount: bigint; unlockTime: bigint; permanent: boolean; released: boolean; counted: boolean };

const DAY = 86_400n;

export const percentOf = (amount: bigint, supply: bigint): number => (supply === 0n ? 0 : Math.min(100, Number((amount * 1_000_000n) / supply) / 10_000));

/** Why a lock is left out of the totals, in plain words. Null means it counts. */
export function skipReason(l: LockLike, now: bigint): string | null {
  if (l.released) return "Already opened.";
  if (!l.counted) return "The vault no longer holds it.";
  if (l.permanent) return null;
  if (l.unlockTime <= now) return "Past its unlock date, so it can be opened any time.";
  if (l.unlockTime < now + BigInt(MIN_DAYS) * DAY) return `Opens in under ${MIN_DAYS} days, too soon to count.`;
  return null;
}

export type Judgement = {
  state: "locked" | "partly_locked" | "not_locked";
  percent: number;
  locked: bigint;
  /** earliest unlock among counted locks; null when none or all are permanent */
  nearest: bigint | null;
  counted: number;
};

/** Totals over ERC-20 locks that count. Dust and near-expiry locks are left out. */
export function judge(locks: LockLike[], supply: bigint, now: bigint): Judgement {
  const live = locks.filter((l) => skipReason(l, now) === null);
  const locked = live.reduce((a, l) => a + l.amount, 0n);
  const percent = percentOf(locked, supply);
  const dated = live.filter((l) => !l.permanent).map((l) => l.unlockTime);
  const nearest = dated.length ? dated.reduce((a, b) => (b < a ? b : a)) : null;
  return { state: stateOf(percent), percent, locked, nearest, counted: live.length };
}

/** The shackle's position for a share of supply. */
export const stateOf = (percent: number): Judgement["state"] => (percent >= FULL_PERCENT ? "locked" : percent >= MIN_PERCENT ? "partly_locked" : "not_locked");

/** Which key guards most of what is locked. */
export const kindOf = (percent: number, quantum: number): "quantum" | "wallet" | "none" => (percent < MIN_PERCENT ? "none" : quantum * 2 >= percent ? "quantum" : "wallet");

export const isoOf = (sec: bigint) => new Date(Number(sec) * 1000).toISOString();

/** The plate's input. A not-locked token with some dust says so instead of "no lock found". */
export function toStatus(j: Judgement): LockStatus {
  if (j.state === "not_locked") return { state: "not_locked", note: j.locked > 0n ? `A lock exists, but it holds ${j.percent < 0.01 ? "under 0.01" : `only ${j.percent.toFixed(2)}`}% of the supply, too little to count.` : undefined };
  return { state: j.state, lockedPercent: j.percent, unlocksAt: j.nearest === null ? null : isoOf(j.nearest) };
}
