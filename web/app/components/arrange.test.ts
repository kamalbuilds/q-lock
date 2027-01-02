import assert from "node:assert/strict";
import { test } from "node:test";
import { arrange, dirOf, inTab } from "./arrange.ts";
import type { BoardRow } from "./vault-data.ts";

const NOW = 1_800_000_000;
const row = (symbol: string, o: Partial<BoardRow> & { vol?: number | null; liq?: number | null; d?: number | null; opened?: number } = {}): BoardRow =>
  ({ symbol, percent: 10, unread: false, quantum: 0, locks: 1, nearest: null, market: { openedAt: o.opened ?? null, volume24hUsd: o.vol ?? null, liquidityUsd: o.liq ?? null, change24h: o.d ?? null }, ...o }) as BoardRow;
const names = (r: BoardRow[]) => r.map((x) => x.symbol).join("");

test("a row without the number goes last whichever way the column is sorted", () => {
  const rows = [row("A", { d: null }), row("B", { d: -5 }), row("C", { d: 9 })];
  assert.equal(names(arrange(rows, "change", false)), "CBA");
  assert.equal(names(arrange(rows, "change", true)), "BCA");
  assert.equal(names(rows), "ABC");
});

test("unlock order: dated locks, then ones that never open, then coins without a lock", () => {
  const rows = [row("N", { locks: 0, percent: 0 }), row("P"), row("L", { nearest: BigInt(NOW + 900) }), row("S", { nearest: BigInt(NOW + 100) })];
  assert.equal(names(arrange(rows, "nearest", dirOf("nearest"))), "SLPN");
});

test("age sorts by time since opening, the youngest first", () => {
  assert.equal(names(arrange([row("O", { opened: 10 }), row("Y", { opened: 99 }), row("U")], "age", dirOf("age"))), "YOU");
});

test("unlocking soon is the next 30 days only, and never a permanent lock", () => {
  const day = 86_400;
  const rows = [row("P"), row("F", { nearest: BigInt(NOW + 31 * day) }), row("B", { nearest: BigInt(NOW + 29 * day) }), row("A", { nearest: BigInt(NOW + 8 * day) })];
  assert.equal(names(inTab("soon", rows, [], NOW)), "AB");
});

test("trending goes by volume, locked by share with empty pools last, quantum only holds quantum", () => {
  const rows = [row("D", { percent: 90, liq: 14 }), row("N", { percent: 50 }), row("A", { percent: 5, liq: 1000, quantum: 5 }), row("B", { percent: 9, liq: 9000 })];
  assert.equal(names(inTab("hot", rows, [row("X", { vol: 1 }), row("Y", { vol: 2 })], NOW)), "YX");
  assert.equal(names(inTab("locked", rows, [], NOW)), "BADN");
  assert.equal(names(inTab("quantum", rows, [], NOW)), "A");
});
