import { test } from "node:test";
import assert from "node:assert/strict";
import { onlyOne, rank, sameName } from "../app/api/search/rank.ts";

const hit = (symbol: string, liquidityUsd: number | null, lockedPercent = 0) => ({ symbol, liquidityUsd, lockedPercent });

test("a locked copy with a shallow pool stays under the deeper coin of the same name", () => {
  const order = rank([hit("IMOK", 702, 10), hit("IMOKX", 90_000), hit("IMOK", 1381), hit("IMOK", null, 50), hit("IMOK", 5420, 20)], "imok");
  assert.deepEqual(order.map((t) => [t.symbol, t.liquidityUsd]), [["IMOK", 5420], ["IMOK", 1381], ["IMOK", 702], ["IMOK", null], ["IMOKX", 90_000]]);
});

test("coins with the very ticker that was typed are counted, so nobody picks for the visitor", () => {
  assert.equal(sameName([hit("IMOK", 1), hit("imok", 2), hit("IMOKX", 3)], "Imok"), 2);
});

test("Enter opens a coin by itself only from a whole list with one coin of that name", () => {
  const rin = hit("RIN", 3470, 2);
  assert.equal(onlyOne({ tokens: [rin], same: 1, lockedOnly: false }), rin);
  assert.equal(onlyOne({ tokens: [rin], same: 1, lockedOnly: true }), undefined, "GeckoTerminal was silent: the deeper RIN is missing");
  assert.equal(onlyOne({ tokens: [rin], same: 13, lockedOnly: false }), undefined);
});
