import { getAddress, isAddress } from "viem";
import { BARS, readCandles, type Bar } from "../../../../lib/market.ts";

export async function GET(req: Request, ctx: { params: Promise<{ ca: string }> }) {
  const { ca } = await ctx.params;
  const bar = new URL(req.url).searchParams.get("bar") ?? "15m";
  if (!isAddress(ca, { strict: false })) return Response.json({ error: "not an address" }, { status: 400 });
  if (!Object.hasOwn(BARS, bar)) return Response.json({ error: `bar is one of ${Object.keys(BARS).join(", ")}` }, { status: 400 });
  return Response.json((await readCandles(getAddress(ca), bar as Bar)) ?? { source: null, candles: [] }, { headers: { "cache-control": "public, max-age=15, s-maxage=30, stale-while-revalidate=120" } });
}
