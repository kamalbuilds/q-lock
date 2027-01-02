import { getAddress, parseAbi, type Address, type PublicClient } from "viem";
import { answered, askEach } from "./rpc.ts";

const abi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function factory() view returns (address)",
  "function getPair(address, address) view returns (address)",
]);

/** The exchanges on X Layer whose pool tokens people lock: PotatoSwap and XLayerSwap. */
const FACTORIES = new Set<Address>([getAddress("0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF"), getAddress("0x717Ab5dE152bcB2F42BA10a6a087373db1A79F84")]);

export type Pair = { pool: Address; sides: [Address, Address] };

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
    return a.status === "success" && b.status === "success" && factory.status === "success" && FACTORIES.has(getAddress(factory.result as Address)) ? [{ pool: getAddress(pool), sides: [getAddress(a.result as Address), getAddress(b.result as Address)] as [Address, Address], factory: factory.result as Address }] : [];
  });
  const named = answered(await askEach(client, { contracts: claims.map(({ factory, sides }) => ({ address: factory, abi, functionName: "getPair", args: sides }) as const) }));
  return claims.flatMap(({ pool, sides }, i) => (named[i].status === "success" && getAddress(named[i].result as Address) === pool ? [{ pool, sides }] : []));
}
