import { test } from "node:test";
import assert from "node:assert/strict";
import { rank, sameName } from "../app/api/search/rank.ts";

const hit = (symbol: string, liquidityUsd: number | null, lockedPercent = 0) => ({ symbol, liquidityUsd, lockedPercent });

test("a locked copy with a shallow pool stays under the deeper coin of the same name", () => {
  const order = rank([hit("IMOK", 702, 10), hit("IMOKX", 90_000), hit("IMOK", 1381), hit("IMOK", null, 50), hit("IMOK", 5420, 20)], "imok");
  assert.deepEqual(order.map((t) => [t.symbol, t.liquidityUsd]), [["IMOK", 5420], ["IMOK", 1381], ["IMOK", 702], ["IMOK", null], ["IMOKX", 90_000]]);
});

test("coins with the very ticker that was typed are counted, so nobody picks for the visitor", () => {
  assert.equal(sameName([hit("IMOK", 1), hit("imok", 2), hit("IMOKX", 3)], "Imok"), 2);
});
