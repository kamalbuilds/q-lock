import { parseAbi, type Address, type PublicClient } from "viem";
import { answered, askEach } from "../rpc.ts";

/** What a token admits about itself. A token can do all of this and say nothing, so a clean answer proves nothing. */
export type Traits = {
  /** balances follow a share or an index, so they change without a transfer */
  elastic: boolean;
  /** the most one transfer may move, null when none is set or it covers the whole supply */
  limit: bigint | null;
  /** a sender has to wait between transfers */
  delay: boolean;
};

// shares (xStocks, stETH), scaled balances (Aave, Ampleforth), credits (Origin), gons (Olympus)
const ELASTIC = parseAbi(["function sharesOf(address) view returns (uint256)", "function scaledBalanceOf(address) view returns (uint256)", "function creditsBalanceOf(address) view returns (uint256)", "function gonsForBalance(uint256) view returns (uint256)"]);
// the names the common launch templates use
const LIMIT = parseAbi(["function maxTransactionAmount() view returns (uint256)", "function maxTxAmount() view returns (uint256)", "function _maxTxAmount() view returns (uint256)", "function maxTransferAmount() view returns (uint256)", "function maxTransaction() view returns (uint256)"]);
const DELAY = parseAbi(["function transferDelayEnabled() view returns (bool)", "function cooldownEnabled() view returns (bool)"]);
const IN_EFFECT = parseAbi(["function limitsInEffect() view returns (bool)"]);

/** Asks the token for the functions such tokens are known by. Throws when X Layer does not answer. */
export async function readTraits(client: PublicClient, token: Address, supply: bigint): Promise<Traits> {
  const ask = [...ELASTIC, ...LIMIT, ...DELAY, ...IN_EFFECT].map((f) => ({ address: token, abi: [f], functionName: f.name, args: f.inputs.map((i) => (i.type === "address" ? token : 1n)) }));
  const res = answered(await askEach(client, { contracts: ask as never })) as { status: string; result?: bigint | boolean }[];
  const said = (from: number, n: number) => res.slice(from, from + n).flatMap((r) => (r.status === "success" ? [r.result!] : []));
  const e = ELASTIC.length, l = LIMIT.length, d = DELAY.length;
  const off = said(e + l + d, 1)[0] === false;
  const limits = (said(e, l) as bigint[]).filter((n) => n > 0n && n < supply);
  return { elastic: said(0, e).length > 0, limit: off || !limits.length ? null : limits.reduce((a, b) => (b < a ? b : a)), delay: !off && said(e + l, d).includes(true) };
}
