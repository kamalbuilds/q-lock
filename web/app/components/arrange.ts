import { MIN_PERCENT } from "./proof.ts";
import type { BoardRow } from "./vault-data";

export type Order = "share" | "soonest" | "longest";

/** Dollars in the pools under which a coin cannot really be traded, so its lock protects nobody yet. */
export const REAL_POOL = 1000;

/** Permanent locks have no date: they open after every dated one. */
const date = (r: BoardRow) => (r.nearest === null ? Infinity : Number(r.nearest));
const VALUE: Record<Order, (r: BoardRow) => number> = {
  share: (r) => -r.percent,
  soonest: date,
  longest: (r) => -date(r),
};

/** Sorted copy, the larger share first between equals. */
export const arrange = (rows: BoardRow[], order: Order): BoardRow[] => {
  const v = VALUE[order];
  return [...rows].sort((a, b) => (v(a) === v(b) ? b.percent - a.percent : v(a) < v(b) ? -1 : 1));
};

/**
 * The board's three groups, each in the chosen order. Coins with a real share behind a post-quantum key lead. Coins with next to
 * nothing in their pools, or that no market source knows, come last. When no source answered for any coin, none is called empty.
 */
export function groups(rows: BoardRow[], order: Order): { quantum: BoardRow[]; wallet: BoardRow[]; thin: BoardRow[] } {
  const all = arrange(rows, order);
  const quoted = rows.some((r) => r.market);
  const quantum = all.filter((r) => r.quantum >= MIN_PERCENT);
  // they lead for what the post-quantum key holds, so that is what ranks them
  if (order === "share") quantum.sort((a, b) => b.quantum - a.quantum);
  const rest = all.filter((r) => r.quantum < MIN_PERCENT);
  const real = (r: BoardRow) => !quoted || (r.market?.liquidityUsd ?? 0) >= REAL_POOL;
  return { quantum, wallet: rest.filter(real), thin: rest.filter((r) => !real(r)) };
}

/** The empty place at the top. made: locks the vault ever took, null when it was not read. A small lock or a position never ranks, and is still a first one. */
export const slotTitle = (made: bigint | null) => (made === 0n ? "First Q-Lock goes here" : "Your Q-Lock goes here");
