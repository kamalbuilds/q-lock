import assert from "node:assert/strict";
import { test } from "node:test";
import { grouped, plainAmount } from "./amount.ts";

test("a decimal comma is a decimal point", () => {
  assert.deepEqual(["1,5", "0,125", ",5", "1234,567", "12.5", "1.", " 500000 "].map(plainAmount), ["1.5", "0.125", ".5", "1234.567", "12.5", "1.", "500000"]);
});

test("a thousands separator is refused, never read as a smaller amount", () => {
  assert.deepEqual(["1,000", "500,000", "1,000,000", "1,000.50", "1.000,50", "1 000"].map(plainAmount), [null, null, null, null, null, null]);
});

test("anything that is not a plain number is refused", () => {
  assert.deepEqual(["", ".", ",", "-1", "1e5", "0x10", "abc"].map(plainAmount), [null, null, null, null, null, null, null]);
});

test("separators are for reading only and never touch the decimals", () => {
  assert.deepEqual(["5", "500", "5000000", "1234567.891011", "0.0001234"].map(grouped), ["5", "500", "5,000,000", "1,234,567.891011", "0.0001234"]);
});
