import { test } from "node:test";
import assert from "node:assert/strict";
import { mixedText, shareText, telegramUrl } from "./share.ts";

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
  assert.match(shareText(pink, { ...t, free: { percent: 3.18, wallets: 1 } }), /^The locking wallet still holds 3\.18% unlocked\.$/m);
  assert.match(shareText(pink, { ...t, free: { percent: 6.18, wallets: 2 } }), /^The 2 locking wallets still hold 6\.18% unlocked\.$/m);
  assert.match(shareText(pink, { ...t, free: { percent: 0, wallets: 1 } }), /^The locking wallet holds nothing else of it\. Other wallets are not checked\.$/m);
  assert.doesNotMatch(shareText(pink, { ...t, free: null }), /wallet still holds/);
});

test("a mixed share names both lockers with their own dates", () => {
  const s = mixedText({ symbol: "IMOK", quantum: 2, quantumUntil: 1_800_000_000n, pink: 20, pinkUntil: null, free: { percent: 6.18, wallets: 2 } });
  assert.match(s, /^\$IMOK: 2\.00% of supply locked in Q-Lock until 15 Jan 2027 08:00 UTC, 20\.0% on PinkLock for good\.$/m);
  assert.match(s, /still hold 6\.18% unlocked/);
  assert.match(s, /#XLayer/);
});
