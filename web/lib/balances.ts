import { erc20Abi, type Address, type PublicClient } from "viem";
import { percentOf } from "../app/components/proof.ts";
import { answered, askEach, readUntil } from "./rpc.ts";

/**
 * Share of supply each wallet held of a token at the block that is printed beside it: read at any other block, a card would name a
 * balance that was not true at the block it names. All null when X Layer did not answer some of it; null for a token that refuses to say.
 */
export async function heldBy(client: PublicClient, asked: { token: Address; wallet: Address; supply: bigint }[], at: bigint, wait = 1000): Promise<(number | null)[]> {
  if (!asked.length) return [];
  try {
    const res = await readUntil(async () => answered(await askEach(client, { blockNumber: at, contracts: asked.map(({ token, wallet }) => ({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }) as const) })), undefined, wait);
    return asked.map(({ supply }, i) => (res[i].status === "success" ? percentOf(res[i].result as bigint, supply) : null));
  } catch (e) {
    console.error("balances of the locking wallets", e);
    return asked.map(() => null);
  }
}
