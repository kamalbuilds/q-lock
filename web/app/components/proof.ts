import type { PinkRecord } from "../../lib/pinklock.ts";
import { fmtPercent } from "./format.ts";

export type LockState = "locked" | "partly_locked" | "not_locked" | "unavailable";

/** What the lockers say about a token. Pages render whatever they are given and never invent a lock. */
export type LockStatus =
  | { state: "locked" | "partly_locked"; lockedPercent: number; unlocksAt: string | null }
  | { state: "not_locked"; note?: string; soon?: Soon }
  | { state: "unavailable"; reason: string };

/** Below this share of supply a token's locks are dust: anyone can lock a few tokens, so it must not read as a commitment. */
export const MIN_PERCENT = 1;
/** From this share of supply the card says Locked. Between MIN_PERCENT and this it says Partly locked. */
export const FULL_PERCENT = 50;
/** A lock this close to opening is not a commitment either. */
export const MIN_DAYS = 7;

/** Every "no supply lock found" comes with what was looked for. lockers: the ones that were read. */
export const lookedFor = (lockers: string) => `We looked for ${MIN_PERCENT}% of supply or more, locked for ${MIN_DAYS} days or longer, on ${lockers}.`;

export const nowSec = () => BigInt(Math.floor(Date.now() / 1000));

export type LockLike = { amount: bigint; unlockTime: bigint; permanent: boolean; released: boolean; counted: boolean; /** more of it opens after unlockTime */ steps?: boolean };

const DAY = 86_400n;

/** Who made the counted Q-Locks, and how much of them. */
export type Maker = { by: string; amount: bigint };

/**
 * Whether the launch wallet stands behind a coin's Q-Locks: 1% of supply or more is its own, or most of what is there when that is
 * less. By amount, because anyone can add a lock of one unit, and a launch wallet can lock dust beside somebody else's half.
 */
export function ownLock(wallet: string, makers: Maker[], supply: bigint): boolean {
  const sum = (m: Maker[]) => m.reduce((a, l) => a + l.amount, 0n);
  const own = sum(makers.filter((m) => m.by === wallet));
  return own > 0n && (own * 100n >= supply * BigInt(MIN_PERCENT) || own * 2n > sum(makers));
}

/** The wallets behind the locks that count, each once. What they hold outside the lock is free to sell. */
export const walletsBehind = <T extends LockLike & { by: string }>(locks: T[], now: bigint): T["by"][] => [...new Set(locks.filter((l) => skipReason(l, now) === null).map((l) => l.by))];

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

/** Large enough to count, still shut, and open within days. Saying "no lock" for it would be false, and calling the coin locked would mislead. */
export type Soon = { percent: number; at: bigint; on: string };

export function soonOf<T extends LockLike & { pq?: unknown }>(locks: T[], supply: bigint, now: bigint): Soon | null {
  const near = locks.filter((l) => !l.released && l.counted && !l.permanent && l.unlockTime > now && l.unlockTime < now + BigInt(MIN_DAYS) * DAY);
  const percent = percentOf(near.reduce((a, l) => a + l.amount, 0n), supply);
  if (percent < MIN_PERCENT) return null;
  const on = [near.some((l) => l.pq) && "Q-Lock", near.some((l) => !l.pq) && "PinkLock"].filter(Boolean).join(" and ");
  return { percent, at: near.reduce((a, l) => (l.unlockTime < a ? l.unlockTime : a), near[0].unlockTime), on };
}

export type Judgement = {
  state: "locked" | "partly_locked" | "not_locked";
  percent: number;
  locked: bigint;
  /** earliest unlock among counted locks; null when none or all are permanent */
  nearest: bigint | null;
  /** nearest is only the first of several days: more of it opens later, or never */
  parts: boolean;
  counted: number;
};

/** Totals over ERC-20 locks that count. Dust and near-expiry locks are left out. */
export function judge(locks: LockLike[], supply: bigint, now: bigint): Judgement {
  const live = locks.filter((l) => skipReason(l, now) === null);
  const locked = live.reduce((a, l) => a + l.amount, 0n);
  const percent = percentOf(locked, supply);
  // a lock that prints as 0.00% of supply sets no date: anyone can add one beside the lock people came to read about
  const seen = live.filter((l) => l.amount * 10_000n >= supply);
  const dates = seen.length ? seen : live;
  const dated = dates.filter((l) => !l.permanent).map((l) => l.unlockTime);
  const nearest = dated.length ? dated.reduce((a, b) => (b < a ? b : a)) : null;
  return { state: stateOf(percent), percent, locked, nearest, parts: dates.some((l) => l.steps) || new Set(dates.map((l) => (l.permanent ? null : l.unlockTime))).size > 1, counted: live.length };
}

type PinkTerms = Pick<PinkRecord, "amount" | "unlockedAmount" | "tgeDate" | "tgeBps" | "cycle" | "cycleBps">;

/** PinkLock opens this one in steps rather than all at once. */
export const inSteps = (r: Pick<PinkRecord, "tgeBps" | "cycle" | "cycleBps">) => r.cycle > 0n && r.cycleBps > 0n && r.tgeBps < 10_000n;

/**
 * A PinkLock record as a lock. One that opens in steps holds what no step before the cutoff releases, whether or not
 * the owner has taken the released part, and its date is the first step after that.
 */
export function pinkLike(r: PinkTerms, now: bigint): LockLike {
  const left = r.amount - r.unlockedAmount;
  const like = { amount: left, unlockTime: r.tgeDate, permanent: false, released: left <= 0n, counted: true, steps: inSteps(r) };
  const cutoff = now + BigInt(MIN_DAYS) * DAY;
  if (like.released || !inSteps(r) || r.tgeDate >= cutoff) return like;
  const steps = (cutoff - 1n - r.tgeDate) / r.cycle;
  const openBps = r.tgeBps + steps * r.cycleBps;
  const needed = (10_000n - r.tgeBps + r.cycleBps - 1n) / r.cycleBps;
  if (openBps >= 10_000n) return { ...like, steps: false, unlockTime: r.tgeDate + needed * r.cycle };
  // PinkLock rounds the first release and each step down on their own
  const held = r.amount - (r.amount * r.tgeBps) / 10_000n - steps * ((r.amount * r.cycleBps) / 10_000n);
  return { ...like, amount: held < left ? held : left, steps: steps + 1n < needed, unlockTime: r.tgeDate + (steps + 1n) * r.cycle };
}

/** Totals over every lock of every source. The page lists at most shown per source, which must never change the totals. */
export function tally<T extends LockLike & { pq?: unknown }>(sources: T[][], supply: bigint, now: bigint, shown: number) {
  const all = sources.flat();
  const quantum = judge(all.filter((l) => l.pq), supply, now);
  const wallet = judge(all.filter((l) => !l.pq), supply, now);
  return {
    judgement: judge(all, supply, now),
    soon: soonOf(all, supply, now),
    quantumPercent: quantum.percent,
    opens: { quantum: quantum.nearest, wallet: wallet.nearest },
    parts: { quantum: quantum.parts, wallet: wallet.parts },
    locks: sources.flatMap((s) => s.slice(0, shown)),
    skipped: all.filter((l) => skipReason(l, now) !== null).length,
  };
}

/** As printed: two decimals under 10%, one from there. */
const printed = (n: number) => Number(n.toFixed(n < 10 ? 2 : 1));

/** What the wallets behind a coin's locks hold outside them, in percent of supply, added up. */
export type Held = { percent: number; wallets: number };

/** Red is for this and nothing else: a share the page has read in a wallet, free to sell, and large enough to matter. By the number as printed, so no two "1.00%" differ in colour. */
export const isLoose = (percent: number | null) => percent !== null && printed(percent) >= MIN_PERCENT;

/** The wallets a share was read from. No page may call it the dev's: a dev can hold more in a wallet nobody reads. */
export const lockingWallets = (n: number) => (n > 1 ? `${n} locking wallets` : "locking wallet");

/** What the launch wallet has to do with a coin's locks. left: wallets whose locks are all left out of the total. */
export function launchLocked(wallet: string, lockers: { counted: Maker[]; left: string[] }, supply: bigint, sure: boolean): string | null {
  const own = percentOf(lockers.counted.reduce((a, m) => (m.by === wallet ? a + m.amount : a), 0n), supply);
  if (lockers.counted.some((m) => m.by === wallet)) return `It also locked ${own < 0.01 ? "under 0.01%" : fmtPercent(own)} of supply, so what it holds is counted above.`;
  if (lockers.left.includes(wallet)) return "It has a lock here that does not count.";
  return sure ? "It did not lock this coin." : null;
}

/** The supply bar in words, adding up to 100 as printed. held is null when it was not read. */
export const supplyParts = (quantum: number, wallet: number, held: Held | null): [string, number][] => [
  ["Post-quantum key", quantum],
  ["Wallet key", wallet],
  [held && held.wallets > 1 ? `${lockingWallets(held.wallets)}, not locked` : "Locking wallet, not locked", held?.percent ?? 0],
  [held === null ? "Not counted as locked" : "Everything else", Math.max(0, 100 - printed(quantum) - printed(wallet) - printed(held?.percent ?? 0))],
];

/** The shackle's position for a share of supply. */
export const stateOf = (percent: number): Judgement["state"] => (percent >= FULL_PERCENT ? "locked" : percent >= MIN_PERCENT ? "partly_locked" : "not_locked");

/** Which key guards most of what is locked. */
export const kindOf = (percent: number, quantum: number): "quantum" | "wallet" | "none" => (percent < MIN_PERCENT ? "none" : quantum * 2 >= percent ? "quantum" : "wallet");

/** The padlock of a coin whose lock opens within days: still shut, and in the colour of the key that opens it. */
export const soonLook = (s: Soon | undefined) => (s ? { kind: s.on === "Q-Lock" ? ("quantum" as const) : ("wallet" as const), state: "locked" as const } : { kind: "none" as const, state: "not_locked" as const });

/** The last second a Date can hold. PinkLock takes any number as a date, and a date past this one would throw. */
const LAST_SEC = 8_640_000_000_000;
export const isoOf = (sec: bigint) => new Date(Math.min(Number(sec), LAST_SEC) * 1000).toISOString();

/**
 * The plate's input. A not-locked token with some dust says so instead of "no supply lock found", and so does one whose lock is about to open.
 * missing names a locker that did not answer: "no lock" would then be a guess, so the state is unknown. A share that was found stands as a minimum.
 */
export function toStatus(j: Judgement, missing?: string, soon?: Soon | null): LockStatus {
  if (j.state === "not_locked" && missing) return { state: "unavailable", reason: missing };
  if (j.state === "not_locked" && soon) return { state: "not_locked", soon };
  if (j.state === "not_locked") return { state: "not_locked", note: j.locked > 0n ? `A lock exists, but it holds ${j.percent < 0.01 ? "under 0.01" : `only ${j.percent.toFixed(2)}`}% of the supply, too little to count.` : undefined };
  return { state: j.state, lockedPercent: j.percent, unlocksAt: j.nearest === null ? null : isoOf(j.nearest) };
}
