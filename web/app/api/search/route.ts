import { searchTokens } from "../../../lib/market.ts";
import { fmtDate } from "../../components/format";
import { isoOf } from "../../components/proof";
import { readBoard, type BoardRow } from "../../components/vault-data";

const where = (r: BoardRow | undefined) => r && `on ${r.lockers.join(" and ")} ${r.nearest === null ? "for good" : `until ${fmtDate(isoOf(r.nearest))}`}`;

/** Tokens by ticker or name: an exact ticker first, then the board, then what trades on X Layer. */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 40);
  if (!q) return Response.json({ tokens: [] });
  const needle = q.toLowerCase();
  const [board, traded] = await Promise.all([readBoard(), searchTokens(q)]);
  const locked = new Map(board.rows.map((r) => [r.token, r]));
  const own = board.rows
    .filter((r) => r.symbol?.toLowerCase().includes(needle) || r.name?.toLowerCase().includes(needle))
    .map((r) => ({ address: r.token, symbol: r.symbol ?? "", name: r.name ?? "", liquidityUsd: r.market?.liquidityUsd ?? null, lockedPercent: r.percent, lock: where(r) }));
  // "nothing by that name" would be a guess
  if (!traded && !own.length) return Response.json({ error: "the token list did not answer" }, { status: 502 });
  const seen = new Set(own.map((t) => t.address));
  const rest = (traded ?? []).filter((t) => !seen.has(t.address)).map((t) => ({ address: t.address, symbol: t.symbol, name: t.name, liquidityUsd: t.liquidityUsd, lockedPercent: locked.get(t.address)?.percent ?? (board.complete ? 0 : null), lock: where(locked.get(t.address)) }));
  // Enter opens the first result, so the coin whose ticker was typed in full comes before ones that only contain it
  const exact = (t: { symbol: string }) => Number(t.symbol.toLowerCase() === needle);
  return Response.json({ tokens: [...own, ...rest].sort((a, b) => exact(b) - exact(a)).slice(0, 8) }, { headers: { "cache-control": "public, max-age=30, s-maxage=60" } });
}
