import { test } from "node:test";
import assert from "node:assert/strict";
import { askText, coinText, noLockText, noLockTitle, pinkLine, poolLine, positionText, shareText, telegramUrl, untilWords } from "./share.ts";

const lock = { locker: "Q-Lock" as const, amount: 5n * 10n ** 14n, unlockTime: 1_800_000_000n, permanent: false, tx: "0xabc" };

test("a Q-Lock share carries token, amount, unlock time and transaction", () => {
  const s = shareText(lock, { symbol: "WOKB", decimals: 18, percent: 0 });
  assert.match(s, /^0\.0005 \$WOKB locked in Q-Lock until 15 Jan 2027 08:00 UTC\.$/m);
  assert.match(s, /only with a post-quantum key/);
  assert.match(s, /oklink\.com\/x-layer\/tx\/0xabc/);
});

test("a PinkLock share never claims a post-quantum key or a transaction we do not have", () => {
  const s = shareText({ ...lock, locker: "PinkLock", tx: null }, { symbol: "IMOK", decimals: 18, percent: 20 });
  assert.match(s, /20\.0% of supply\) locked in PinkLock/);
  assert.match(s, /owner's wallet key/);
  assert.doesNotMatch(s, /post-quantum key|Tx:/);
});

test("a lock that opens in steps names the date this amount is held to, not the next step", () => {
  const s = shareText({ ...lock, locker: "PinkLock", steps: true, tx: null }, { symbol: "IMOK", decimals: 18, percent: 20 });
  assert.match(s, /locked in PinkLock until at least 15 Jan 2027 08:00 UTC, then opening in steps\.$/m);
});

test("the Telegram link carries the page and the text", () => {
  const u = new URL(telegramUrl("IMOK & friends", "https://x.y/t/0x1"));
  assert.equal(u.origin + u.pathname, "https://t.me/share/url");
  assert.equal(u.searchParams.get("url"), "https://x.y/t/0x1");
  assert.equal(u.searchParams.get("text"), "IMOK & friends");
});

test("a permanent lock can be shared without formatting its unlock date", () => {
  const s = shareText({ ...lock, unlockTime: 2n ** 64n - 1n, permanent: true }, { symbol: "WOKB", decimals: 18, percent: 0 });
  assert.match(s, /locked in Q-Lock for good\.$/m);
  assert.match(s, /oklink\.com\/x-layer\/tx\/0xabc/);
});

test("a share says what the same wallet still holds, only when that was read", () => {
  const t = { symbol: "IMOK", decimals: 18, percent: 20 };
  const pink = { ...lock, locker: "PinkLock" as const, tx: null };
  assert.match(shareText(pink, { ...t, free: { percent: 3.18, wallets: 1 } }), /^The locking wallet still holds 3\.18% unlocked\. Other wallets are not checked\.$/m);
  assert.match(shareText(pink, { ...t, free: { percent: 6.18, wallets: 2 } }), /^The 2 locking wallets still hold 6\.18% unlocked\. Other wallets are not checked\.$/m);
  assert.match(shareText(pink, { ...t, free: { percent: 0, wallets: 1 } }), /^The locking wallet holds nothing else of it\. Other wallets are not checked\.$/m);
  assert.doesNotMatch(shareText(pink, { ...t, free: null }), /wallet still holds/);
});

test("a coin with both lockers names each with its own share and date", () => {
  const s = coinText({ symbol: "IMOK", shares: [{ percent: 2, on: "Q-Lock", at: 1_800_000_000n, parts: false }, { percent: 20, on: "PinkLock", at: null, parts: false }], free: { percent: 6.18, wallets: 2 } });
  assert.match(s, /^\$IMOK: 2\.00% of supply locked in Q-Lock until 15 Jan 2027 08:00 UTC, 20\.0% on PinkLock for good\.$/m);
  assert.match(s, /still hold 6\.18% unlocked/);
  assert.doesNotMatch(s, /Opens only/);
});

test("a coin with several Q-Locks is posted with all of them, not with the newest one", () => {
  const s = coinText({ symbol: "TAX", shares: [{ percent: 45, on: "Q-Lock", at: 1_800_000_000n, parts: true }], free: null });
  assert.match(s, /^\$TAX: 45\.0% of supply locked in Q-Lock opening in parts from 15 Jan 2027 08:00 UTC\.$/m);
  assert.match(s, /^Opens only with a post-quantum key/m);
});

test("a lock in parts is never said to open whole on its first date", () => {
  const at = 1_800_000_000n;
  assert.equal(pinkLine(at, true, 1), "The next part of it opens 15 Jan 2027.");
  assert.equal(pinkLine(at, false, 1), "From 15 Jan 2027 the locking wallet can take it.");
  assert.equal(untilWords(at, true), "opening in parts from 15 Jan 2027");
  assert.deepEqual([untilWords(at, false), untilWords(null, false)], ["until 15 Jan 2027", "for good"]);
});

test("asking for a lock never denies one the page names", () => {
  const none = { state: "not_locked" as const };
  assert.match(askText("$IMOK", none, false), /cannot see a lock on your supply\. Make your key file/);
  const soon = askText("$IMOK", { ...none, soon: { percent: 20, at: 1_800_000_000n, on: "PinkLock" } }, true);
  assert.match(soon, /20\.0% of supply on PinkLock opens 15 Jan 2027, too soon to count\. Lock it with Q-Lock/);
  const small = askText("$IMOK", { ...none, note: "A lock exists, but it holds only 0.90%." }, true);
  assert.match(small, /under 1% of your supply is locked/);
  for (const t of [soon, small]) assert.doesNotMatch(t, /cannot see/);
});

test("no key is said to open a permanent lock", () => {
  const forever = { unlockTime: 2n ** 64n - 1n, permanent: true, tx: null };
  for (const s of [shareText({ ...lock, ...forever }, { symbol: "IMOK", decimals: 18, percent: 1 }), positionText({ what: "Uniswap V4 position 7", ...forever })]) {
    assert.match(s, /^Nobody can open it/m);
    assert.doesNotMatch(s, /Opens only with/);
  }
  assert.match(positionText({ what: "Uniswap V3 position 7", unlockTime: 1_800_000_000n, permanent: false, tx: null }), /^Uniswap V3 position 7 locked in Q-Lock until 15 Jan 2027 08:00 UTC\.\nOpens only with a post-quantum key/);
});

const pool = { pair: [{ symbol: "LABUBU" }, { symbol: "WOKB" }] as const, percent: 99.19, nearest: 1921838400n, several: false, on: "PinkLock", exchange: "PotatoSwap", holds: "23.08M LABUBU and 78.28 WOKB", share: 11 };
test("a locked pool is named with its share, its locker and its date", () => {
  assert.equal(poolLine(pool), "99.2% of a LABUBU/WOKB pool on PotatoSwap is locked on PinkLock until 25 Nov 2030.");
  assert.match(poolLine({ ...pool, several: true }), /until 25 Nov 2030 at the earliest\.$/);
  assert.match(poolLine({ ...pool, nearest: null, on: "Q-Lock" }), /locked in Q-Lock for good\.$/);
});

test("the post about a coin with no counted lock says what was found and asks nobody for anything", () => {
  const c = { tag: "$XENO", lockers: "PinkLock", pool: null, launch: 0 };
  const none = { state: "not_locked" as const };
  const soon = { ...none, soon: { percent: 20, at: 1_800_000_000n, on: "PinkLock" } };
  const s = noLockText({ ...c, status: none });
  assert.match(s, /^No supply lock found for \$XENO on PinkLock \(1% or more, 7 days or longer\)\.$/m);
  assert.match(s, /^The launch wallet holds 0%\. Other wallets are not checked\.$/m);
  assert.doesNotMatch(s, /Dev of|Lock it/);
  assert.match(noLockText({ ...c, pool, status: none }), /99\.2% of a LABUBU\/WOKB pool on PotatoSwap is locked .* That pool holds 23\.08M LABUBU and 78\.28 WOKB, 11\.0% of supply\./);
  assert.match(noLockText({ ...c, status: soon }), /^\$XENO: 20\.0% of supply on PinkLock opens 15 Jan 2027, too soon to count\.$/m);
  assert.doesNotMatch(noLockText({ ...c, status: soon }), /No supply lock/);
  assert.deepEqual([noLockTitle(none), noLockTitle(soon), noLockTitle({ ...none, note: "dust" })], ["No supply lock found", "Lock opens 15 Jan 2027", "Under 1% locked"]);
});
