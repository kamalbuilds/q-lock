import assert from "node:assert/strict";
import { test } from "node:test";
import { PERMANENT } from "../../lib/vault/config.ts";
import { confirmed, keyFileName, opensAt, sameWord, wordFor } from "./wizard-text.ts";

const APR = BigInt(Date.UTC(2027, 3, 2, 8, 23) / 1000);

test("the key file name holds the coin, the date and the key", () => {
  assert.match(keyFileName("IMOK", APR, "0x01"), /^qlock-IMOK-2-Apr-2027-[0-9a-f]{8}\.json$/);
  assert.match(keyFileName("$抗 量/子..\\", APR, "0x01"), /^qlock-抗量子-2-Apr-2027-/);
  assert.match(keyFileName("🚀🚀", APR, "0x01"), /^qlock-coin-2-Apr-2027-/);
  assert.match(keyFileName(null, PERMANENT, "0x01"), /^qlock-coin-permanent-/);
  assert.match(keyFileName("USD₮0WOKBLP", APR, "0x01"), /^qlock-USD0WOKBLP-2-Apr-2027-/);
  assert.notEqual(keyFileName("IMOK", APR, "0x01"), keyFileName("IMOK", APR, "0x02"));
});

test("the opening time names its zone, and the local one only when it differs", () => {
  assert.deepEqual(opensAt(APR, "UTC"), { utc: "2 Apr 2027, 08:23 UTC", local: null });
  assert.match(opensAt(APR, "Asia/Kolkata").local!, /^2 Apr 2027.*13:53 /);
});

test("a permanent lock is confirmed by typing the ticker, and by nothing less", () => {
  assert.ok(sameWord(" imok ", "IMOK") && sameWord("量子猫", "量子猫") && sameWord("ＩＭＯＫ", "IMOK"));
  for (const no of ["", " ", "IMO", "IMOK2", "yes"]) assert.equal(sameWord(no, "IMOK"), false, no);
  assert.equal(sameWord("", ""), false, "a token without a ticker cannot be confirmed by typing nothing");
});

test("a typed word counts for the lock it was typed for and no other", () => {
  const t = { lock: "0xme|0xcoin|5|permanent", text: "imok" };
  assert.equal(confirmed(t, t.lock, "IMOK"), true);
  for (const other of ["0xme|0xcoin|50|permanent", "0xme|0xother|5|permanent", "0xme|0xcoin|5|90", "0xyou|0xcoin|5|permanent"]) assert.equal(confirmed(t, other, "IMOK"), false, other);
  assert.equal(confirmed({ lock: "", text: "" }, "", ""), false);
});

test("what the page shows is enough to type, or the page asks for a plain word", () => {
  assert.equal(sameWord("PEPE", "PEPE\u200b"), true);
  assert.equal(sameWord("MY CAT", "MY  CAT"), true);
  assert.equal(sameWord("PEP", "PEPE"), false);
  for (const t of ["IMOK", "my cat", "量子猫", "ＯＫＢ"]) assert.equal(sameWord(t, wordFor(t)), true, t);
  for (const t of ["", "\u200b", "❤️", "USD₮0"]) assert.equal(wordFor(t), "FOREVER", t);
});

test("a key made before the day is known carries no date in its name", () => {
  assert.match(keyFileName("IMOK", null, "0x01"), /^qlock-IMOK-[0-9a-f]{8}\.json$/);
});
