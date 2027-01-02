import { erc20Abi, formatUnits, getAddress, parseAbi, type Address } from "viem";
import { answered } from "@/lib/rpc";
import { NFT_MANAGERS } from "@/lib/vault/config";
import { publicClient } from "./wallet";

export type Token = { address: Address; symbol: string; decimals: number; balance: bigint; supply: bigint };

/** What this wallet holds among the given tokens, read in one call from X Layer. */
export async function readHoldings(account: Address, tokens: Address[]): Promise<Token[]> {
  const res = answered(await publicClient.multicall({
    allowFailure: true,
    contracts: tokens.flatMap((address) => [
      { address, abi: erc20Abi, functionName: "balanceOf", args: [account] } as const,
      { address, abi: erc20Abi, functionName: "symbol" } as const,
      { address, abi: erc20Abi, functionName: "decimals" } as const,
      { address, abi: erc20Abi, functionName: "totalSupply" } as const,
    ]),
  }));
  return tokens
    .flatMap((address, i): Token[] => {
      const [balance, symbol, decimals, supply] = res.slice(i * 4, i * 4 + 4);
      if (balance.status !== "success" || symbol.status !== "success" || decimals.status !== "success" || supply.status !== "success" || balance.result === 0n) return [];
      return [{ address, symbol: symbol.result as string, decimals: decimals.result as number, balance: balance.result as bigint, supply: supply.result as bigint }];
    })
    .sort((a, b) => share(b) - share(a));
}

/** A dev's own coin is the one they hold the largest share of, so it belongs at the top. */
const share = (t: Token) => (t.supply === 0n ? 0 : Number(formatUnits(t.balance, t.decimals)) / Number(formatUnits(t.supply, t.decimals)));

const v3Abi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);
export type Side = { address: Address; symbol: string };
export type Position = { tokenId: bigint; fee: number; pair: [Side, Side] };

/** The two tokens inside one V3 position, whoever owns it now. */
export async function readV3Pair(tokenId: bigint): Promise<[Side, Side]> {
  const p = await publicClient.readContract({ address: NFT_MANAGERS.uniswapV3, abi: v3Abi, functionName: "positions", args: [tokenId] });
  const side = async (raw: Address): Promise<Side> => ({ address: getAddress(raw), symbol: await publicClient.readContract({ address: raw, abi: erc20Abi, functionName: "symbol" }) });
  return Promise.all([side(p[2]), side(p[3])]);
}

/** The wallet's Uniswap V3 positions, newest first, that still hold liquidity. V4 keeps no list per owner, so those are entered by number. */
export async function readV3Positions(account: Address): Promise<Position[]> {
  const nft = { address: NFT_MANAGERS.uniswapV3, abi: v3Abi } as const;
  const count = await publicClient.readContract({ ...nft, functionName: "balanceOf", args: [account] });
  const n = Number(count);
  if (!n) return [];
  const ids = await publicClient.multicall({ allowFailure: false, contracts: Array.from({ length: n }, (_, i) => ({ ...nft, functionName: "tokenOfOwnerByIndex", args: [account, count - 1n - BigInt(i)] }) as const) });
  const infos = await publicClient.multicall({ allowFailure: false, contracts: ids.map((id) => ({ ...nft, functionName: "positions", args: [id] }) as const) });
  const open = infos.flatMap((p, i) => (p[7] > 0n ? [{ tokenId: ids[i], token0: getAddress(p[2]), token1: getAddress(p[3]), fee: p[4] }] : []));
  const tokens = [...new Set(open.flatMap((p) => [p.token0, p.token1]))];
  const symbols = await publicClient.multicall({ allowFailure: true, contracts: tokens.map((address) => ({ address, abi: erc20Abi, functionName: "symbol" }) as const) });
  const sides = new Map(tokens.map((address, i): [Address, Side] => [address, { address, symbol: symbols[i].result ?? address.slice(0, 6) }]));
  return open.map((p) => ({ tokenId: p.tokenId, fee: p.fee, pair: [sides.get(p.token0)!, sides.get(p.token1)!] }));
}
