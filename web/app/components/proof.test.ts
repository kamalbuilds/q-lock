import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "../../lib/pinklock.ts";
import { isoOf, judge, kindOf, launchLocked, ownLock, percentOf, pinkLike, skipReason, supplyParts, tally, toStatus, walletsBehind, type LockLike, isLoose } from "./proof.ts";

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

test("totals cover every lock of every source, however few are listed", () => {
  // the lock that matters is the oldest, behind 300 tiny ones, and one source must not use up the other's places
  const pink = [...Array.from({ length: 300 }, () => lock({ amount: 0n })), lock({ amount: 600n })];
  const quantum = [...Array.from({ length: 20 }, () => lock({ amount: 1n, released: true })), lock({ amount: 200n })].map((l) => ({ ...l, pq: {} }));
  const t = tally<LockLike & { pq?: object }>([quantum, pink], SUPPLY, NOW, 12);
  assert.equal(t.judgement.percent, 80);
  assert.equal(t.judgement.counted, 302);
  assert.equal(t.quantumPercent, 20);
  assert.equal(t.skipped, 20);
  assert.equal(t.locks.length, 24);
});

test("each kind of key has its own first opening, and none when that part is permanent", () => {
  const wallet = [lock({ unlockTime: NOW + 40n * DAY }), lock({ unlockTime: NOW + 20n * DAY }), lock({ unlockTime: NOW + DAY })];
  const quantum = [lock({ unlockTime: NOW + 90n * DAY, pq: {} } as Partial<LockLike>)];
  assert.deepEqual(tally([quantum, wallet], SUPPLY, NOW, 12).opens, { quantum: NOW + 90n * DAY, wallet: NOW + 20n * DAY });
  assert.equal(tally([[lock({ permanent: true, pq: {} } as Partial<LockLike>)], wallet], SUPPLY, NOW, 12).opens.quantum, null);
});

test("supply in a lock that opens this week is never called free to move", () => {
  const j = judge([lock({ amount: 1000n, unlockTime: NOW + DAY })], SUPPLY, NOW);
  assert.equal(j.percent, 0);
  const rest = supplyParts(0, j.percent, null).at(-1)!;
  assert.equal(rest[1], 100);
  assert.equal(supplyParts(11.25, 20, null).at(-1)![1].toFixed(1), "68.7");
  assert.equal(supplyParts(11.25, 20, { percent: 3.18, wallets: 1 }).at(-1)![1].toFixed(1), "65.5");
  // two wallets added up are never called one
  assert.match(supplyParts(2, 20, { percent: 6.18, wallets: 2 })[2][0], /2 locking wallets/);
  assert.doesNotMatch(rest[0], /free|unlocked|move/i);
});

test("only wallets behind locks that count are looked at, each once", () => {
  const by = (wallet: string, o: Partial<LockLike> = {}) => ({ ...lock(o), by: wallet });
  assert.deepEqual(walletsBehind([by("a"), by("a"), by("b", { released: true }), by("c", { unlockTime: NOW + DAY }), by("d", { permanent: true })], NOW), ["a", "d"]);
});

test("a PinkLock lock that opens in steps keeps counting for what later steps release", () => {
  // 20% first, then 10% every 30 days, and nothing withdrawn yet
  const r = { amount: 1000n, unlockedAmount: 0n, tgeDate: NOW - 40n * DAY, tgeBps: 2000n, cycle: 30n * DAY, cycleBps: 1000n };
  const l = pinkLike(r, NOW);
  assert.equal(l.amount, 700n); // 20% and one step are out
  assert.equal(l.unlockTime, NOW + 20n * DAY);
  assert.equal(skipReason(l, NOW), null);
  // a step inside the next 7 days is as good as out
  assert.equal(pinkLike({ ...r, tgeDate: NOW - 25n * DAY }, NOW).amount, 700n);
  // taking the opened part out changes nothing for the rest
  assert.equal(pinkLike({ ...r, unlockedAmount: 300n }, NOW).amount, 700n);
  // not started yet: all of it is held until the first step
  assert.deepEqual([pinkLike({ ...r, tgeDate: NOW + 30n * DAY }, NOW).amount, pinkLike({ ...r, tgeDate: NOW + 30n * DAY }, NOW).unlockTime], [1000n, NOW + 30n * DAY]);
  // PinkLock rounds every release down by itself: 1 + 8 * 1 of 19 are out, not 90% of 19
  assert.equal(pinkLike({ amount: 19n, unlockedAmount: 0n, tgeDate: NOW - 76n * DAY, tgeBps: 1000n, cycle: 10n * DAY, cycleBps: 1000n }, NOW).amount, 10n);
  // every step has passed
  assert.match(skipReason(pinkLike({ ...r, tgeDate: NOW - 400n * DAY }, NOW), NOW)!, /Past/);
  // a plain lock past its date still opens at once
  assert.match(skipReason(pinkLike({ ...r, tgeBps: 0n, cycle: 0n, cycleBps: 0n }, NOW), NOW)!, /Past/);
});

test("a date no calendar can hold does not throw", () => {
  assert.match(isoOf(2n ** 256n - 1n), /^\+275760/);
  assert.equal(isoOf(0n), "1970-01-01T00:00:00.000Z");
});

test("no lock found is only said when every locker answered", () => {
  const none = judge([], SUPPLY, NOW);
  assert.deepEqual(toStatus(none, "PinkLock did not answer."), { state: "unavailable", reason: "PinkLock did not answer." });
  assert.equal(toStatus(none, "").state, "not_locked");
  // a share that was found still stands
  assert.equal(toStatus(judge([lock({ amount: 200n })], SUPPLY, NOW), "PinkLock did not answer.").state, "partly_locked");
});

test("red is for a share that was read and is 1% of supply or more", () => {
  assert.deepEqual([null, 0, 0.03, 0.99, 1, 3.18, 90].map(isLoose), [false, false, false, false, true, true, true]);
});

test("a lock with 6 days to go is named with its size and date, not called no lock", () => {
  const near = lock({ amount: 200n, unlockTime: NOW + 6n * DAY });
  const t = tally([[near]], SUPPLY, NOW, 12);
  const s = toStatus(t.judgement, undefined, t.soon);
  assert.deepEqual(s, { state: "not_locked", soon: { percent: 20, at: NOW + 6n * DAY, on: "PinkLock" } });
  // one more day and it counts, one that is past or dust says nothing
  assert.equal(tally([[lock({ amount: 200n, unlockTime: NOW + 7n * DAY })]], SUPPLY, NOW, 12).soon, null);
  assert.equal(tally([[lock({ amount: 200n, unlockTime: NOW - 1n })]], SUPPLY, NOW, 12).soon, null);
  assert.equal(tally([[lock({ amount: 9n, unlockTime: NOW + DAY })]], SUPPLY, NOW, 12).soon, null);
  assert.equal(tally([[near, { ...near, pq: {} }]], SUPPLY, NOW, 12).soon!.on, "Q-Lock and PinkLock");
});

test("two shares that print the same have the same colour", () => {
  assert.deepEqual([0.994, 0.996, 1, 1.0001].map((n) => [n.toFixed(2), isLoose(n)]), [["0.99", false], ["1.00", true], ["1.00", true], ["1.00", true]]);
});

test("a launch wallet whose only lock does not count is not said to have made none", () => {
  const by = (who: string, amount = 30n) => ({ by: who, amount });
  assert.match(launchLocked("A", { counted: [by("A")], left: [] }, SUPPLY, true)!, /^It also locked 3\.00% of supply/);
  assert.match(launchLocked("A", { counted: [by("B")], left: ["A"] }, SUPPLY, true)!, /does not count/);
  assert.match(launchLocked("A", { counted: [by("B")], left: [] }, SUPPLY, true)!, /did not lock/);
  assert.equal(launchLocked("A", { counted: [by("B")], left: [] }, SUPPLY, false), null, "a locker that did not answer may hold one");
});

test("a stranger's one unit does not take a lock from the launch wallet, and its own dust does not give it somebody else's", () => {
  const supply = 10n ** 27n;
  const pct = (by: string, n: bigint) => ({ by, amount: (supply * n) / 100n });
  assert.equal(ownLock("dev", [{ by: "other", amount: 1n }, pct("dev", 40n)], supply), true);
  assert.equal(ownLock("dev", [{ by: "dev", amount: 1n }, pct("other", 40n)], supply), false);
  assert.equal(ownLock("dev", [pct("other", 40n)], supply), false);
  // a small lock that is all its own, with a unit thrown in beside it
  assert.equal(ownLock("dev", [{ by: "dev", amount: supply / 200n }, { by: "other", amount: 1n }], supply), true);
});

test("one lock that opens in steps is in parts, like several locks on several days", () => {
  // XTB on PinkLock: 10% of it every 30 days
  const day = 86_400n, steps = { amount: 220n, unlockedAmount: 0n, tgeDate: NOW - 40n * day, tgeBps: 1000n, cycle: 30n * day, cycleBps: 1000n };
  const at = (now: bigint) => judge([pinkLike(steps, now)], SUPPLY, now);
  assert.deepEqual([at(NOW).parts, at(NOW).counted], [true, 1]);
  assert.equal(at(NOW + 200n * day).parts, false, "only the last step is left");
  assert.equal(judge([lock()], SUPPLY, NOW).parts, false);
  assert.equal(judge([lock(), lock()], SUPPLY, NOW).parts, false, "two locks on one day open at once");
  assert.equal(judge([lock(), lock({ permanent: true })], SUPPLY, NOW).parts, true);
});

test("a unit somebody else locked sets no date for the coin", () => {
  const supply = 10n ** 27n, big = lock({ amount: supply / 10n, unlockTime: NOW + 90n * DAY });
  const j = judge([big, lock({ amount: 1n })], supply, NOW);
  assert.deepEqual([j.nearest, j.parts, j.counted], [NOW + 90n * DAY, false, 2]);
  assert.equal(judge([lock({ amount: 1n })], supply, NOW).nearest, NOW + 30n * DAY, "alone it is all there is to say");
});
