import { encodeAbiParameters, encodePacked, erc20Abi, getAddress, keccak256, parseAbi, zeroAddress, BaseError, ContractFunctionRevertedError, ContractFunctionZeroDataError, type Address, type PublicClient } from "viem";
import { askEach, readUntil } from "../rpc.ts";
import { NFT_MANAGERS, V3_FACTORY, V4_POOL_MANAGER } from "./config.ts";

const abi = parseAbi([
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
  "function getPool(address, address, uint24) view returns (address)",
  "function slot0() view returns (uint160)",
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function getPoolAndPositionInfo(uint256 tokenId) view returns (PoolKey poolKey, uint256 info)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
  "function extsload(bytes32) view returns (uint256)",
]);

export type PositionSide = { address: Address; symbol: string; /** base units inside the position now, fees left out; null when the pool has no price or the token no decimals */ amount: bigint | null; decimals: number };
export type Position = { pair: [PositionSide, PositionSide]; /** no liquidity: the NFT is there and nothing is in it */ empty: boolean; /** code the pool runs on every trade or withdrawal, V4 only */ hook: Address | null };

/** Whether a locked position may be called locked liquidity: there is some in it, and it is the token's when one is given. Anyone can empty a position and lock the NFT. */
export const isLiquidity = (p: Position | null, token?: Address): p is Position => !!p && !p.empty && (!token || p.pair.some((s) => s.address === token));

const int24 = (n: bigint) => Number(BigInt.asIntN(24, n));

/** What liquidity between two ticks is worth in each token at this price. Worked out in doubles: near the edge of the range that costs some digits, and still leaves more than are shown. */
export function amountsOf(liquidity: bigint, sqrtPriceX96: bigint, tickLower: number, tickUpper: number): [bigint, bigint] {
  const [lo, hi] = [1.0001 ** (tickLower / 2), 1.0001 ** (tickUpper / 2)];
  const at = Math.min(Math.max(Number(sqrtPriceX96) / 2 ** 96, lo), hi);
  const l = Number(liquidity);
  return [BigInt(Math.floor((l * (hi - at)) / (at * hi))), BigInt(Math.floor(l * (at - lo)))];
}

type Raw = { pair: [Address, Address]; liquidity: bigint; price: bigint; ticks: [number, number]; hook: Address | null };

async function readRaw(client: PublicClient, manager: Address, tokenId: bigint, blockNumber: bigint): Promise<Raw> {
  const at = { address: manager, abi, blockNumber } as const;
  if (getAddress(manager) === NFT_MANAGERS.uniswapV3) {
    const p = await client.readContract({ ...at, functionName: "positions", args: [tokenId] });
    const pool = await client.readContract({ address: V3_FACTORY, abi, blockNumber, functionName: "getPool", args: [p[2], p[3], p[4]] });
    const price = pool === zeroAddress ? 0n : await client.readContract({ address: pool, abi, blockNumber, functionName: "slot0" });
    return { pair: [p[2], p[3]], liquidity: p[7], price, ticks: [p[5], p[6]], hook: null };
  }
  const [[k, info], liquidity] = await Promise.all([client.readContract({ ...at, functionName: "getPoolAndPositionInfo", args: [tokenId] }), client.readContract({ ...at, functionName: "getPositionLiquidity", args: [tokenId] })]);
  // the pool manager has no getter for a price: it is the low 160 bits of the first word of pools[id], and that mapping is at slot 6
  const id = keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }], [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks]));
  const word = await client.readContract({ address: V4_POOL_MANAGER, abi, blockNumber, functionName: "extsload", args: [keccak256(encodePacked(["bytes32", "uint256"], [id, 6n]))] });
  return { pair: [k.currency0, k.currency1], liquidity, price: BigInt.asUintN(160, word), ticks: [int24(info >> 8n), int24(info >> 32n)], hook: k.hooks === zeroAddress ? null : k.hooks };
}

/** The chain answered, and the answer is that there is no such position. Asking again changes nothing. */
const refused = (e: unknown) => e instanceof BaseError && !!e.walk((x) => x instanceof ContractFunctionRevertedError || x instanceof ContractFunctionZeroDataError);

/**
 * What each position held at one block. Null for one that could not be read. A node may be a few blocks behind the one that named
 * the block, so silence is asked about again before it counts. The amounts move with the pool's price, so they are
 * read at the block the page prints, or two screens with the same block number show two different amounts.
 */
export async function readPositions(client: PublicClient, asked: { manager: Address; tokenId: bigint }[], blockNumber: bigint, wait = 1000): Promise<(Position | null)[]> {
  const raws = await Promise.all(asked.map((a) => readUntil(() => readRaw(client, a.manager, a.tokenId, blockNumber).catch((e) => (refused(e) ? null : Promise.reject(e))), undefined, wait).catch(() => null)));
  const tokens = [...new Set(raws.flatMap((r) => r?.pair ?? []))].filter((t) => t !== zeroAddress);
  const facts = await askEach(client, { per: 2, contracts: tokens.flatMap((address) => [{ address, abi: erc20Abi, functionName: "symbol" } as const, { address, abi: erc20Abi, functionName: "decimals" } as const]) });
  const side = (address: Address, amount: bigint | null): PositionSide => {
    if (address === zeroAddress) return { address, symbol: "OKB", amount, decimals: 18 };
    const i = tokens.indexOf(address) * 2;
    const [symbol, decimals] = [facts[i], facts[i + 1]];
    return { address: getAddress(address), symbol: symbol.status === "success" ? String(symbol.result) : `${address.slice(0, 6)}\u2026${address.slice(-4)}`, amount: decimals.status === "success" ? amount : null, decimals: decimals.status === "success" ? Number(decimals.result) : 0 };
  };
  return raws.map((r) => {
    if (!r || BigInt(r.pair[1]) === 0n) return null; // no such position
    const [a, b] = r.price > 0n ? amountsOf(r.liquidity, r.price, ...r.ticks) : [null, null];
    return { pair: [side(r.pair[0], a), side(r.pair[1], b)], empty: r.liquidity === 0n, hook: r.hook };
  });
}
