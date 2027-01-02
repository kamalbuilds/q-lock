/** Enter opens the first result, so the order is an exact ticker, then the deepest pool. A lock is a label here and never a boost: anyone can lock a copy. */
export function rank<T extends { symbol: string; liquidityUsd: number | null }>(hits: T[], q: string): T[] {
  const needle = q.toLowerCase();
  const exact = (t: T) => Number(t.symbol.toLowerCase() === needle);
  return [...hits].sort((a, b) => exact(b) - exact(a) || (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1));
}

/** How many coins have exactly the ticker that was typed. With more than one, nobody may pick for the visitor. */
export const sameName = (hits: { symbol: string }[], q: string) => hits.filter((t) => t.symbol.toLowerCase() === q.toLowerCase()).length;
