import { ScanError, scanToken, type ScanErrorCode } from "../../../../../lib/scan.ts";

const STATUS: Record<ScanErrorCode, number> = { invalid_address: 400, not_a_contract: 404, not_erc20: 422, rpc_unavailable: 502 };

export async function GET(_req: Request, ctx: { params: Promise<{ ca: string }> }) {
  const { ca } = await ctx.params;
  try {
    return Response.json(await scanToken(ca));
  } catch (e) {
    if (e instanceof ScanError) return Response.json({ error: { code: e.code, message: e.message } }, { status: STATUS[e.code] });
    throw e;
  }
}
