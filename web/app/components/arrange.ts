import type { BoardRow } from "./vault-data";

export type Tab = "hot" | "locked" | "soon" | "quantum";
export type SortKey = "age" | "change" | "cap" | "liquidity" | "volume" | "trades" | "percent" | "nearest";

/** A month: what "unlocking soon" means. */
const SOON = 30 * 86_400;

/** Buys and sells together, null when nobody counted them. */
export const tradesOf = (m: BoardRow["market"]) => (m?.buys24h == null || m.sells24h === null ? null : m.buys24h + m.sells24h);

const VALUE: Record<SortKey, (r: BoardRow) => number | null> = {
  // newest first when going up: the time since it opened is what the column shows
  age: (r) => (r.market?.openedAt ? -r.market.openedAt : null),
  change: (r) => r.market?.change24h ?? null,
  cap: (r) => r.market?.marketCapUsd ?? r.market?.fdvUsd ?? null,
  liquidity: (r) => r.market?.liquidityUsd ?? null,
  volume: (r) => r.market?.volume24hUsd ?? null,
  trades: (r) => tradesOf(r.market),
  percent: (r) => (r.unread ? null : r.percent),
  // a lock that never opens comes after every dated one, a coin without a lock has no date at all
  nearest: (r) => (r.locks === 0 ? null : r.nearest === null ? Infinity : Number(r.nearest)),
};

/** Which way a column sorts on the first press: dates and ages from the closest, amounts from the largest. */
export const dirOf = (key: SortKey) => key === "nearest" || key === "age";

/** Sorted copy. Rows without the number go last whichever way it is sorted. */
export function arrange(rows: BoardRow[], key: SortKey, up: boolean): BoardRow[] {
  const v = VALUE[key];
  return [...rows].sort((a, b) => {
    const [x, y] = [v(a), v(b)];
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return (x < y ? -1 : 1) * (up ? 1 : -1);
  });
}

export function inTab(tab: Tab, rows: BoardRow[], hot: BoardRow[], readAt: number): BoardRow[] {
  if (tab === "hot") return arrange(hot, "volume", false);
  if (tab === "soon") return arrange(rows.filter((r) => r.nearest !== null && Number(r.nearest) - readAt <= SOON), "nearest", true);
  if (tab === "quantum") return arrange(rows.filter((r) => r.quantum > 0), "percent", false);
  // By pool depth, not by value: a price in a $40 pool can put any number on a lock.
  return arrange(rows, "liquidity", false);
}
