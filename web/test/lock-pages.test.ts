import assert from "node:assert/strict";
import { test } from "node:test";
import { keccak256 } from "viem";
import { fmtWhen, icsText, localWhen } from "../app/lock/[id]/when.ts";
import { recipientOf } from "../app/lock/[id]/recipient.ts";
import { keyEnding, matchLocks, readKeyText, readQuery } from "../app/locks/find.ts";
import { sealKeyFile } from "../lib/vault/keyfile.ts";
import { createSeeds, publicKeys } from "../lib/vault/keys.ts";

const AT = Date.UTC(2027, 3, 2, 8, 23, 45) / 1000;

test("opening time carries its zone, local time only when it differs", () => {
  assert.equal(fmtWhen(AT), "2 Apr 2027, 08:23 UTC");
  assert.equal(localWhen(AT, "UTC"), null);
  assert.equal(localWhen(AT, "Africa/Abidjan"), null);
  assert.match(localWhen(AT, "Asia/Kolkata")!, /^2 Apr 2027, 13:53 /);
});

test("calendar file: CRLF, UTC times, escaped text, folded lines", () => {
  const ics = icsText({ uid: "lock-0@q", at: AT, made: AT - 60, title: "Lock 0 opens: 20M A,B;C\\D\r\nEND:VEVENT", url: "https://example.org/lock/0", note: `Bring the key file and its passphrase. ${"龙".repeat(40)}` });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/(^|[^\r])\n/.test(ics), "bare line feed");
  assert.ok(ics.includes("DTSTART:20270402T082345Z\r\n") && ics.includes("DTSTAMP:20270402T082245Z\r\n"));
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  const whole = ics.replace(/\r\n /g, "");
  assert.ok(whole.includes("SUMMARY:Lock 0 opens: 20M A\\,B\\;C\\\\D\\nEND:VEVENT\r\n"), "symbol stays inside its line");
  assert.equal(whole.split("\r\n").filter((l) => l === "END:VEVENT").length, 1);
  assert.ok(whole.includes("\\nhttps://example.org/lock/0\r\n"));
});

test("a lock is found by number, coin address and key file", async () => {
  const seeds = createSeeds();
  const file = JSON.stringify(await sealKeyFile(seeds, "correct horse battery"));
  const hash = keccak256(publicKeys(seeds).mlDsa);
  const coin = "0xaCfC9277254f63Ede9C6Bb0521B20121C8654665";
  const other = `0x${"11".repeat(32)}` as const;
  const locks = [
    { id: 0n, token: coin, mlDsaPkHash: other },
    { id: 1n, token: "0xbeC0c3CF27280D481d366d7E4F97392c328BB3e0", mlDsaPkHash: hash },
  ];
  const ids = (w: ReturnType<typeof readQuery>) => matchLocks(locks, w).map((l) => l.id);
  assert.deepEqual(ids(readQuery(" #1 ")), [1n]);
  assert.deepEqual(ids(readQuery("lock 0")), [0n]);
  assert.deepEqual(ids(readQuery("7")), []);
  assert.deepEqual(ids(readQuery(coin.toLowerCase())), [0n]);
  assert.deepEqual(ids(readKeyText(file)), [1n]);
  assert.throws(() => readQuery("0x12"), /Too short/);
  assert.throws(() => readKeyText("hello"), /Not a Q-Lock key file/);
  assert.equal(keyEnding(hash), `${hash.slice(2, 10)}.json`);
});

test("a recipient whose capitals fail their check is refused, not quietly corrected", () => {
  const good = "0xaCfC9277254f63Ede9C6Bb0521B20121C8654665";
  assert.deepEqual(recipientOf(` ${good} `), { address: good });
  assert.deepEqual(recipientOf(good.toLowerCase()), { address: good });
  assert.deepEqual(recipientOf(`0x${good.slice(2).toUpperCase()}`), { address: good });
  // one letter's case changed, and one digit changed
  for (const bad of [good.replace("aCfC", "acfC"), good.replace("9277", "9278")]) assert.match((recipientOf(bad) as { error: string }).error, /capital letters/);
  for (const bad of ["", "0x12", `${good}0`, good.slice(2)]) assert.match((recipientOf(bad) as { error: string }).error, /42 characters/);
});
