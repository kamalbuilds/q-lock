import { test } from "node:test";
import assert from "node:assert/strict";
import { getAddress, toFunctionSelector, type Hex } from "viem";
import { traitText } from "../../app/lock/wizard-text.ts";
import { readTraits } from "../../lib/vault/traits.ts";
import { clientWith, TOKEN } from "./harness.ts";

const SUPPLY = 1_000n * 10n ** 18n;
const clean = { elastic: false, limit: null, delay: false };

/** Runtime code that answers each function named with one word and reverts on any other call. */
const answers = (words: Record<string, bigint>): Hex => {
  const list = Object.entries(words);
  const jump = 6 + list.length * 11 + 5; // where the first answer starts
  const pad = (n: number | bigint, bytes: number) => BigInt(n).toString(16).padStart(bytes * 2, "0");
  return `0x60003560e01c${list.map(([f], i) => `8063${toFunctionSelector(`function ${f}`).slice(2)}1461${pad(jump + i * 42, 2)}57`).join("")}60006000fd${list.map(([, v]) => `5b7f${pad(v, 32)}60005260206000f3`).join("")}`;
};
const read = (words: Record<string, bigint>) => readTraits(clientWith({ [TOKEN]: { code: answers(words) } }), TOKEN, SUPPLY);

test("real X Layer tokens: a tokenised stock that keeps shares is caught, a memecoin and wrapped OKB are not", async () => {
  const live = clientWith({});
  const of = (a: string) => readTraits(live, getAddress(a), SUPPLY);
  assert.deepEqual(await of("0x909369940f22dC1c143aC78753A33f41597138B1"), { ...clean, elastic: true }); // ANTx
  assert.deepEqual(await of("0xaCfC9277254f63Ede9C6Bb0521B20121C8654665"), clean); // IMOK
  assert.deepEqual(await of("0xe538905cf8410324e03A5A23C1c177a474D59b2b"), clean); // WOKB burns all gas on a function it does not have
});

test("transfer limits count while they are in effect and hold less than the supply", async () => {
  assert.deepEqual(await read({ "maxTransactionAmount()": SUPPLY / 100n }), { ...clean, limit: SUPPLY / 100n });
  assert.deepEqual(await read({ "_maxTxAmount()": SUPPLY / 50n, "maxTxAmount()": SUPPLY / 200n, "transferDelayEnabled()": 1n }), { ...clean, limit: SUPPLY / 200n, delay: true });
  assert.deepEqual(await read({ "maxTransactionAmount()": SUPPLY / 100n, "transferDelayEnabled()": 1n, "limitsInEffect()": 0n }), clean);
  assert.deepEqual(await read({ "maxTransactionAmount()": SUPPLY, "transferDelayEnabled()": 0n }), clean);
  assert.deepEqual(await read({ "scaledBalanceOf(address)": 0n }), { ...clean, elastic: true });
});

test("each trait is told in its own sentence, and a clean token gets none", () => {
  assert.deepEqual(traitText(clean, "ABC", 18), []);
  const all = traitText({ elastic: true, limit: 10n ** 19n, delay: true }, "ABC", 18);
  assert.equal(all.length, 3);
  assert.match(all[0], /^ABC changes balances by itself/);
  assert.match(all[1], /at most 10 in one transfer/);
});
