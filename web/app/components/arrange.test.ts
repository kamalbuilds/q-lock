import assert from "node:assert/strict";
import { test } from "node:test";
import { arrange, groups, slotTitle } from "./arrange.ts";
import type { BoardRow } from "./vault-data.ts";

const row = (symbol: string, o: Partial<BoardRow> & { liq?: number | null } = {}): BoardRow => ({ symbol, percent: 10, quantum: 0, nearest: 100n, value: null, market: o.liq === undefined ? null : { liquidityUsd: o.liq }, ...o }) as BoardRow;
const names = (r: BoardRow[]) => r.map((x) => x.symbol).join("");

test("the board ranks by share of supply, and a permanent lock is the longest and never the soonest", () => {
  const rows = [row("A", { percent: 5, nearest: 300n }), row("B", { percent: 9, nearest: null }), row("C", { percent: 7, nearest: 200n })];
  assert.equal(names(arrange(rows, "share")), "BCA");
  assert.equal(names(arrange(rows, "soonest")), "CAB");
  assert.equal(names(arrange(rows, "longest")), "BAC");
  assert.equal(names(rows), "ABC", "the input is left alone");
});

test("equals go by share", () => {
  assert.equal(names(arrange([row("N"), row("M", { percent: 20 })], "soonest")), "MN");
});

test("post-quantum locks lead whatever the order, but dust behind one does not buy the lead", () => {
  const rows = [row("W", { percent: 90, liq: 9000 }), row("Q", { percent: 2, quantum: 2, liq: 5 }), row("D", { percent: 30, quantum: 0.01, liq: 9000 })];
  const g = groups(rows, "share");
  assert.deepEqual([names(g.quantum), names(g.wallet), names(g.thin)], ["Q", "WD", ""]);
  const mixed = [row("M", { percent: 21, quantum: 1.5 }), row("P", { percent: 9, quantum: 9 })];
  assert.equal(names(groups(mixed, "share").quantum), "PM", "a big wallet-key lock does not lift a small post-quantum one");
});

test("coins with a nearly empty pool rank apart, unless no market source answered", () => {
  const rows = [row("T", { percent: 79, liq: 14 }), row("U", { percent: 60 }), row("R", { percent: 20, liq: 1000 })];
  const g = groups(rows, "share");
  assert.deepEqual([names(g.wallet), names(g.thin)], ["R", "TU"]);
  assert.equal(names(groups([row("X"), row("Y", { percent: 50 })], "share").wallet), "YX");
});

test("the first place is only called first when the vault was read and never held a lock", () => {
  assert.match(slotTitle(0n), /^First/);
  assert.match(slotTitle(1n), /^Your/, "a small lock, a short one or a position is a lock too");
  assert.match(slotTitle(null), /^Your/, "not read");
});
