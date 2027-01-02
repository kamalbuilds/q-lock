import { test } from "node:test";
import assert from "node:assert/strict";
import { barFor, placeMarks } from "./chart-marks.ts";
import type { Candle } from "../../lib/market.ts";

const candles = [100, 200, 300].map((t) => [t, 1, 1, 1, 1, 1] as Candle);

test("a lock sits on the candle it was made in", () => {
  assert.deepEqual(placeMarks(candles, [{ at: 199, quantum: false }, { at: 200, quantum: false }, { at: 9999, quantum: true }]), {
    placed: [{ time: 100, quantum: false, n: 1 }, { time: 200, quantum: false, n: 1 }, { time: 300, quantum: true, n: 1 }],
    before: 0,
  });
});

test("locks in one candle share a mark, and older ones are counted", () => {
  assert.deepEqual(placeMarks(candles, [{ at: 250, quantum: true }, { at: 210, quantum: false }, { at: 99, quantum: true }]), {
    placed: [{ time: 200, quantum: true, n: 2 }],
    before: 1,
  });
  assert.deepEqual(placeMarks([], [{ at: 250, quantum: true }]), { placed: [], before: 0 });
});

test("bar size follows the coin's age", () => {
  const day = 86_400;
  assert.deepEqual([null, 0, day, 4 * day, 14 * day, 60 * day].map(barFor), ["1h", "5m", "15m", "1h", "4h", "1d"]);
});
