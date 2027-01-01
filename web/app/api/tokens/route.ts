import { activeTokens } from "../../../lib/market.ts";
import { readBoard } from "../../components/vault-data";

/** Addresses the wizard checks a connected wallet for: tokens that trade on X Layer and tokens that already have locks. */
export async function GET() {
  const [board, active] = await Promise.all([readBoard(), activeTokens()]);
  return Response.json({ tokens: [...new Set([...board.rows.map((r) => r.token), ...active.map((t) => t.address)])].slice(0, 150) }, { headers: { "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600" } });
}
