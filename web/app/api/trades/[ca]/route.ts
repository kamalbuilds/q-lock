import { getAddress, isAddress } from "viem";
import { readTrades } from "../../../../lib/market.ts";

/** trades is null when they could not be read, which is not the same as none. */
export async function GET(_req: Request, ctx: { params: Promise<{ ca: string }> }) {
  const { ca } = await ctx.params;
  if (!isAddress(ca, { strict: false })) return Response.json({ error: "not an address" }, { status: 400 });
  return Response.json({ trades: await readTrades(getAddress(ca)) }, { headers: { "cache-control": "public, max-age=15, s-maxage=30, stale-while-revalidate=120" } });
}
