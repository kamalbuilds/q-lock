import { test } from "node:test";
import assert from "node:assert/strict";
import { readPinkToken, type PinkRecord } from "../lib/pinklock.ts";

const TOKEN = "0xaCfC9277254f63Ede9C6Bb0521B20121C8654665";

/** Answers like the contract: both ends inclusive, every read pinned to a block. */
function chain(total: number, short = false) {
  const asked: [bigint, bigint][] = [];
  const c = {
    getBlockNumber: async () => 77n,
    readContract: async ({ functionName, args, blockNumber }: { functionName: string; args: readonly bigint[]; blockNumber: bigint }) => {
      assert.equal(blockNumber, 77n);
      if (functionName === "totalLockCountForToken") return BigInt(total);
      const [, start, end] = args;
      asked.push([start, end]);
      const n = Number(end - start) + (short ? 0 : 1);
      return Array.from({ length: n }, (_, i) => ({ id: start + BigInt(i) }) as PinkRecord);
    },
  };
  return { c: c as never, asked };
}

test("every PinkLock record of a token is read, past the first 200 and past one round of pages", async () => {
  for (const total of [0, 1, 200, 201, 1200, 4207]) {
    const { c, asked } = chain(total);
    const { block, records } = await readPinkToken(TOKEN, c);
    assert.equal(block, 77n);
    assert.deepEqual(records.map((r) => Number(r.id)), Array.from({ length: total }, (_, i) => i));
    assert.ok(asked.every(([a, b]) => b - a < 200n));
  }
});

test("a short page fails the read instead of passing for the whole list", async () => {
  await assert.rejects(readPinkToken(TOKEN, chain(450, true).c), /incomplete/);
});
