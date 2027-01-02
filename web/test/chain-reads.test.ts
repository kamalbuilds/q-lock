import { test } from "node:test";
import assert from "node:assert/strict";
import { getAddress, type Address, type PublicClient } from "viem";
import { heldBy } from "../lib/balances.ts";
import { deepest, pairsAmong } from "../lib/pools.ts";

const a = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`);
type Call = { address: Address; functionName: string; args?: readonly unknown[] };
/** A chain that answers each call from one function, and notes the block it was asked about. */
const chain = (say: (c: Call, block?: bigint) => unknown) => {
  const blocks: (bigint | undefined)[] = [];
  const multicall = async ({ contracts, blockNumber }: { contracts: Call[]; blockNumber?: bigint }) => {
    blocks.push(blockNumber);
    return contracts.map((c) => {
      const result = say(c, blockNumber);
      return result === undefined ? { status: "failure", error: new Error("reverted") } : { status: "success", result };
    });
  };
  return { client: { multicall } as unknown as PublicClient, blocks };
};

test("a wallet that sold after the printed block is shown with what it held at that block", async () => {
  const { client, blocks } = chain((_, block) => (block !== undefined && block <= 100n ? 300n : 0n));
  assert.deepEqual(await heldBy(client, [{ token: a(1), wallet: a(2), supply: 1000n }], 100n, 0), [30]);
  assert.deepEqual(blocks, [100n]);
});

test("only a pool its exchange vouches for is a pool: a made-up pair cannot put a locked pool on a coin's page", async () => {
  const [real, copy, own, coin] = [a(10), a(11), a(12), a(13)];
  const exchange = getAddress("0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF");
  const fake = a(14);
  const { client } = chain((c) => {
    if (c.functionName === "getPair") return c.address === exchange ? real : own;
    if (c.address === coin) return undefined; // an ordinary token has no token0
    if (c.functionName === "factory") return c.address === own ? fake : exchange; // copy names the real exchange, own brings its own
    return c.functionName === "token0" ? a(1) : a(2);
  });
  assert.deepEqual(await pairsAmong(client, [real, copy, own, coin]), [{ pool: real, sides: [a(1), a(2)], exchange: "PotatoSwap" }]);
});

test("a pool with a few coins in it says nothing about the coin, however much of it is locked", () => {
  const pool = (n: number) => ({ pool: a(n), sides: [a(1), a(2)] as [Address, Address], exchange: "PotatoSwap" });
  // banmao: 0.28% of supply in a pool of which 97.7% is locked
  const share = new Map([[a(20), 0.28], [a(21), 11], [a(22), 1], [a(23), 30]]);
  assert.deepEqual(deepest([20, 21, 22, 23].map(pool), share, 5).map((p) => p.pool), [a(23), a(21), a(22)]);
  assert.equal(deepest([20, 21, 22, 23].map(pool), share, 1).length, 1);
});
