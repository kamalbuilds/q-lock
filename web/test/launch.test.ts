import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, http } from "viem";
import { xLayer } from "viem/chains";
import { findLaunch, firstBlock } from "../lib/launch.ts";

test("the first block is found exactly, at every edge, and asks the same blocks as the chain grows", async () => {
  for (const [born, head] of [[1n, 1n], [1n, 100n], [100n, 100n], [63n, 64n], [64n, 64n], [65n, 1000n], [777n, 1000n]]) assert.equal(await firstBlock(async (b) => b >= born, head), born, `${born} of ${head}`);
  const asked = async (head: bigint) => {
    const seen: bigint[] = [];
    await firstBlock(async (b) => (seen.push(b), b >= 777n), head);
    return seen.filter((b) => b <= 1000n);
  };
  assert.deepEqual(await asked(1000n), await asked(1010n));
});

test("IMOK's launch wallet on mainnet is the one OKX lists as its developer", async () => {
  const client = createPublicClient({ chain: xLayer, transport: http(process.env.XLAYER_RPC_URL || undefined) });
  assert.equal((await findLaunch(client, "0xaCfC9277254f63Ede9C6Bb0521B20121C8654665"))?.wallet, "0x596A8eC448112EEAdFf980189A82321cF3fFA44D");
});
