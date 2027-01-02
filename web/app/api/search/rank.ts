/** Enter opens the first result, so the order is an exact ticker, then the deepest pool. A lock is a label here and never a boost: anyone can lock a copy. */
export function rank<T extends { symbol: string; liquidityUsd: number | null }>(hits: T[], q: string): T[] {
  const needle = q.toLowerCase();
  const exact = (t: T) => Number(t.symbol.toLowerCase() === needle);
  return [...hits].sort((a, b) => exact(b) - exact(a) || (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1));
}

/** What the search answers. same: coins with the very ticker, listed or not. lockedOnly: the pool list did not answer, so only coins with a lock are here. */
export type Found<T> = { tokens: T[]; same: number; lockedOnly: boolean };

/** The coin Enter may open by itself. With two of one name, or a list with holes in it, the visitor picks. */
export const onlyOne = <T,>(f: Found<T>): T | undefined => (f.lockedOnly || f.same > 1 ? undefined : f.tokens[0]);

/** How many coins have exactly the ticker that was typed. With more than one, nobody may pick for the visitor. */
export const sameName = (hits: { symbol: string }[], q: string) => hits.filter((t) => t.symbol.toLowerCase() === q.toLowerCase()).length;
