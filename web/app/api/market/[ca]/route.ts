import { getAddress, isAddress } from "viem";
import { readMarket } from "../../../../lib/market.ts";

export async function GET(_req: Request, ctx: { params: Promise<{ ca: string }> }) {
  const { ca } = await ctx.params;
  if (!isAddress(ca, { strict: false })) return Response.json({ error: "not an address" }, { status: 400 });
  return Response.json({ market: await readMarket(getAddress(ca)) }, { headers: { "cache-control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300" } });
}
