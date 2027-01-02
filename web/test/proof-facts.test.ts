import { test } from "node:test";
import assert from "node:assert/strict";
import type { PublicClient } from "viem";
import { checkedAt, opening, releasedAt } from "../app/t/facts.ts";

const DAY = 86_400n;
const AT = 1_800_000_000n;
const lock = (amount: bigint, unlockTime = AT) => ({ amount, unlockTime, permanent: false });
const steps = (opens: bigint) => ({ id: 1n, owner: "0x0000000000000000000000000000000000000001" as const, schedule: { opens, firstBps: 2500, everySec: 100, eachBps: 2500, fullBy: opens + 300n } });

test("what opens on a date is that day's locks only", () => {
  assert.equal(opening([lock(100n), lock(100n, AT + 60n), lock(500n, AT + 30n * DAY)], AT, 1000n), 20);
  assert.equal(opening([{ ...lock(100n), permanent: true }], AT, 1000n), 0);
});

test("a lock that opens in steps gives its first step, and no number for a later one", () => {
  assert.equal(opening([{ ...lock(400n), pink: steps(AT) }], AT, 1000n), 10);
  assert.equal(opening([lock(100n), { ...lock(400n), pink: steps(AT - 100n) }], AT, 1000n), null);
});

test("a release is dated by the exact block the lock turned released, never asking about a block before the lock", async () => {
  const [made, out, head] = [80_000_000n, 80_777_777n, 80_900_000n];
  const client = {
    readContract: async ({ blockNumber }: { blockNumber: bigint }) => (assert.ok(blockNumber > made && blockNumber <= head), { released: blockNumber >= out }),
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: blockNumber * 2n }),
  } as unknown as PublicClient;
  assert.equal(await releasedAt(client, "0x0000000000000000000000000000000000000002", { id: 1n, lockedAtBlock: made, block: head }), out * 2n);
});

test("a card says the day and the block it was checked", () => {
  assert.equal(checkedAt("2027-01-02T09:00:00.000Z", 80_113_573), "Checked 2 Jan 2027, block 80,113,573");
});
