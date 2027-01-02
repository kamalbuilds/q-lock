import { getAddress, isAddress } from "viem";
import { readLogo } from "../../../../lib/market.ts";

const HEADERS = { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" };

/** A tile in a colour of its own, with the ticker's first letters, for tokens nobody lists a logo for. */
function tile(address: string, symbol: string) {
  const hue = Number.parseInt(address.slice(2, 8), 16) % 360;
  const text = [...symbol].filter((c) => /[\p{L}\p{N}]/u.test(c)).slice(0, 2).join("").toUpperCase() || address.slice(2, 4).toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><rect width="96" height="96" fill="hsl(${hue} 34% 26%)"/><text x="48" y="49" text-anchor="middle" dominant-baseline="central" font-family="ui-sans-serif,system-ui,sans-serif" font-weight="700" font-size="38" fill="hsl(${hue} 70% 86%)">${text}</text></svg>`;
}

export async function GET(req: Request, ctx: { params: Promise<{ ca: string }> }) {
  const { ca } = await ctx.params;
  if (!isAddress(ca, { strict: false })) return new Response("not an address", { status: 400 });
  const address = getAddress(ca);
  // the sources answer a page full of logos in part, so one that is missing is asked for twice
  const logo = (await readLogo(address)) ?? (await new Promise((done) => setTimeout(done, 800)).then(() => readLogo(address)));
  if (logo) return new Response(logo.bytes, { headers: { ...HEADERS, "content-type": logo.type, "cache-control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800" } });
  const symbol = (new URL(req.url).searchParams.get("s") ?? "").slice(0, 12);
  // kept for a minute only: OKX answers a burst of requests in part, and the next visit gets the rest
  return new Response(tile(address, symbol), { headers: { ...HEADERS, "content-type": "image/svg+xml", "cache-control": "public, max-age=60, s-maxage=60" } });
}
