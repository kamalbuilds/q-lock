import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "../../lib/pinklock.ts";
import { judge, kindOf, percentOf, skipReason, toStatus, type LockLike } from "./proof.ts";

const NOW = 1_800_000_000n;
const DAY = 86_400n;
const lock = (o: Partial<LockLike> = {}): LockLike => ({ amount: 100n, unlockTime: NOW + 30n * DAY, permanent: false, released: false, counted: true, ...o });
const SUPPLY = 1000n;

test("percent uses bigint maths and never passes 100", () => {
  assert.equal(percentOf(1n, 3n), 33.3333);
  assert.equal(percentOf(5n, 0n), 0);
  assert.equal(percentOf(2000n, 1000n), 100);
});

test("a lock counts unless released, gone, expired or about to open", () => {
  assert.equal(skipReason(lock(), NOW), null);
  assert.equal(skipReason(lock({ permanent: true, unlockTime: 2n ** 64n - 1n }), NOW), null);
  assert.match(skipReason(lock({ released: true }), NOW)!, /opened/);
  assert.match(skipReason(lock({ counted: false }), NOW)!, /no longer/);
  assert.match(skipReason(lock({ unlockTime: NOW - 1n }), NOW)!, /Past/);
  assert.match(skipReason(lock({ unlockTime: NOW + 6n * DAY }), NOW)!, /under 7 days/);
  assert.equal(skipReason(lock({ unlockTime: NOW + 7n * DAY }), NOW), null);
});

test("dust and short locks do not make a token look locked", () => {
  const dust = judge([lock({ amount: 9n })], SUPPLY, NOW); // 0.9%
  assert.equal(dust.state, "not_locked");
  assert.match((toStatus(dust) as { note?: string }).note!, /0\.90%/);
  assert.match((toStatus(judge([lock({ amount: 1n })], 10n ** 9n, NOW)) as { note?: string }).note!, /under 0\.01%/);
  const short = judge([lock({ amount: 900n, unlockTime: NOW + DAY })], SUPPLY, NOW);
  assert.equal(short.state, "not_locked");
  assert.equal(short.locked, 0n);
  assert.equal((toStatus(short) as { note?: string }).note, undefined);
});

test("states switch at 1 and 50 percent, and totals add the live locks only", () => {
  assert.equal(judge([lock({ amount: 10n })], SUPPLY, NOW).state, "partly_locked");
  assert.equal(judge([lock({ amount: 499n })], SUPPLY, NOW).state, "partly_locked");
  const j = judge([lock({ amount: 300n }), lock({ amount: 200n, unlockTime: NOW + 90n * DAY }), lock({ amount: 400n, released: true })], SUPPLY, NOW);
  assert.equal(j.state, "locked");
  assert.equal(j.percent, 50);
  assert.equal(j.locked, 500n);
  assert.equal(j.nearest, NOW + 30n * DAY);
  assert.equal(j.counted, 2);
});

test("a permanent lock has no unlock date", () => {
  const j = judge([lock({ amount: 600n, permanent: true, unlockTime: 2n ** 64n - 1n })], SUPPLY, NOW);
  assert.equal(j.state, "locked");
  assert.equal(j.nearest, null);
  assert.equal((toStatus(j) as { unlocksAt: string | null }).unlocksAt, null);
});

test("no locks is not locked, with no note", () => {
  assert.deepEqual(toStatus(judge([], SUPPLY, NOW)), { state: "not_locked", note: undefined });
});

test("PinkLock plain lock opens all at once, vesting lock opens in steps", () => {
  assert.deepEqual(schedule({ tgeDate: 1000n, tgeBps: 0n, cycle: 0n, cycleBps: 0n }), { opens: 1000n, firstBps: 10000, fullBy: 1000n });
  // 20% at TGE then 10% a day: 8 more days
  assert.deepEqual(schedule({ tgeDate: 1000n, tgeBps: 2000n, cycle: 86400n, cycleBps: 1000n }), { opens: 1000n, firstBps: 2000, everySec: 86400, eachBps: 1000, fullBy: 1000n + 8n * 86400n });
  // 2% at TGE then 2% a day: 49 more days
  assert.equal((schedule({ tgeDate: 0n, tgeBps: 200n, cycle: 86400n, cycleBps: 200n }) as { fullBy: bigint }).fullBy, 49n * 86400n);
  // uneven split rounds up to one more cycle
  assert.equal((schedule({ tgeDate: 0n, tgeBps: 0n, cycle: 100n, cycleBps: 3000n }) as { fullBy: bigint }).fullBy, 400n);
});

test("the lock takes the colour of the key that guards most of it", () => {
  assert.equal(kindOf(20, 0), "wallet");
  assert.equal(kindOf(20, 10), "quantum");
  assert.equal(kindOf(20, 9), "wallet");
  assert.equal(kindOf(0.9, 0.9), "none");
});
