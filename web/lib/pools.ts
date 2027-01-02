import { getAddress, parseAbi, type Address, type PublicClient } from "viem";
import { MIN_PERCENT } from "../app/components/proof.ts";
import { answered, askEach } from "./rpc.ts";

const abi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function factory() view returns (address)",
  "function getPair(address, address) view returns (address)",
]);

/** The exchanges on X Layer whose pool tokens people lock, by their factory. */
const FACTORIES = new Map<Address, string>([
  [getAddress("0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF"), "PotatoSwap"],
  [getAddress("0x717Ab5dE152bcB2F42BA10a6a087373db1A79F84"), "XLayerSwap"],
]);

export type Pair = { pool: Address; sides: [Address, Address]; exchange: string };

/** The pools worth a word on a coin's page, the one with most of the coin first. Anyone can open a pool with a few coins in it and lock all of it, so one under 1% of supply says nothing. share: percent of supply in each pool. */
export const deepest = (pairs: Pair[], share: Map<Address, number>, most: number) =>
  pairs.filter((p) => (share.get(p.pool) ?? 0) >= MIN_PERCENT).sort((a, b) => share.get(b.pool)! - share.get(a.pool)!).slice(0, most);

/**
 * Which of these tokens are the pool tokens of a real pool. Anyone can write a contract that names a popular coin as its token0 and
 * lock all of it, so the exchange's own factory has to name this very address for the pair. Throws when the chain did not answer.
 */
export async function pairsAmong(client: PublicClient, tokens: Address[]): Promise<Pair[]> {
  const facts = answered(
    await askEach(client, { per: 3, contracts: tokens.flatMap((address) => [{ address, abi, functionName: "token0" } as const, { address, abi, functionName: "token1" } as const, { address, abi, functionName: "factory" } as const]) }),
  );
  const claims = tokens.flatMap((pool, i) => {
    const [a, b, factory] = facts.slice(i * 3, i * 3 + 3);
    return a.status === "success" && b.status === "success" && factory.status === "success" && FACTORIES.has(getAddress(factory.result as Address)) ? [{ pool: getAddress(pool), exchange: FACTORIES.get(getAddress(factory.result as Address))!, sides: [getAddress(a.result as Address), getAddress(b.result as Address)] as [Address, Address], factory: factory.result as Address }] : [];
  });
  const named = answered(await askEach(client, { contracts: claims.map(({ factory, sides }) => ({ address: factory, abi, functionName: "getPair", args: sides }) as const) }));
  return claims.flatMap(({ pool, sides, exchange }, i) => (named[i].status === "success" && getAddress(named[i].result as Address) === pool ? [{ pool, sides, exchange }] : []));
}
