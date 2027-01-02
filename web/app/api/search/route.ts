import { searchTokens } from "../../../lib/market.ts";
import { fmtDate, fmtPercent } from "../../components/format";
import { isoOf } from "../../components/proof";
import { readBoard, type BoardRow } from "../../components/vault-data";
import { rank } from "./rank";

const where = (r: BoardRow | undefined) => r && `on ${r.lockers.join(" and ")} ${r.nearest === null ? "for good" : `until ${fmtDate(isoOf(r.nearest))}`}`;

/** Tokens by ticker or name, from the board and from what trades on X Layer. */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 40);
  if (!q) return Response.json({ tokens: [] });
  const needle = q.toLowerCase();
  const [board, traded] = await Promise.all([readBoard(), searchTokens(q)]);
  const locked = new Map(board.rows.map((r) => [r.token, r]));
  // one source for the order wherever it answered: two count a pool differently
  const depth = new Map(traded?.map((t) => [t.address, t.liquidityUsd]));
  const soon = new Map(board.soon.map((s) => [s.token, `${fmtPercent(s.soon.percent)} ${s.soon.on === "PinkLock" ? "on" : "in"} ${s.soon.on} opens ${fmtDate(isoOf(s.soon.at))}`]));
  const own = board.rows
    .filter((r) => r.symbol?.toLowerCase().includes(needle) || r.name?.toLowerCase().includes(needle))
    .map((r) => ({ address: r.token, symbol: r.symbol ?? "", name: r.name ?? "", liquidityUsd: depth.get(r.token) ?? r.market?.liquidityUsd ?? null, lockedPercent: r.percent, lock: where(r) }));
  // "nothing by that name" would be a guess
  if (!traded && !own.length) return Response.json({ error: "the token list did not answer" }, { status: 502 });
  const seen = new Set(own.map((t) => t.address));
  const rest = (traded ?? []).filter((t) => !seen.has(t.address)).map((t) => ({ address: t.address, symbol: t.symbol, name: t.name, liquidityUsd: t.liquidityUsd, lockedPercent: locked.get(t.address)?.percent ?? (board.complete ? 0 : null), lock: where(locked.get(t.address)), soon: locked.has(t.address) ? undefined : soon.get(t.address) }));
  return Response.json({ tokens: rank([...own, ...rest], q).slice(0, 8) }, { headers: { "cache-control": "public, max-age=30, s-maxage=60" } });
}
