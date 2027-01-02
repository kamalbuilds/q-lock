import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtAmount, fmtChange, fmtDate, fmtLeft, fmtLeftShort, fmtPercent, fmtPrice, fmtUsd } from "./format.ts";
import { diagnoseAddress } from "./address.ts";

test("amounts and percents", () => {
  assert.equal(fmtAmount(1_234_567n * 10n ** 18n, 18), "1.23M");
  assert.equal(fmtAmount(1234n * 10n ** 6n, 6), "1,234");
  assert.equal(fmtAmount(5n * 10n ** 17n, 18), "0.5");
  assert.equal(fmtAmount(5n * 10n ** 14n, 18), "0.0005");
  assert.equal(fmtAmount(0n, 18), "0");
  assert.equal(fmtPercent(4.5678), "4.57%");
  assert.equal(fmtPercent(42.42), "42.4%");
});

test("time left shows two units", () => {
  assert.equal(fmtLeft(71 * 86400 + 4 * 3600 + 59), "71 days 4 hours");
  assert.equal(fmtLeft(86400), "1 day 0 hours");
  assert.equal(fmtLeft(5 * 3600 + 12 * 60), "5 hours 12 minutes");
  assert.equal(fmtLeft(20), "1 minute");
  assert.equal(fmtLeft(0), "now");
  assert.equal(fmtLeft(800 * 86400), "2 years 2 months");
  assert.equal(fmtLeft(727 * 86400), "1 year 11 months");
  assert.equal(fmtDate("2027-03-12T10:00:00Z"), "12 Mar 2027");
});

test("address diagnosis", () => {
  const ok = "0xe538905cf8410324e03A5A23C1c177a474D59b2b";
  assert.deepEqual(diagnoseAddress(` "${ok}" `), { ok: true, address: ok });
  assert.deepEqual(diagnoseAddress(`https://web3.okx.com/token/x-layer/${ok}`), { ok: true, address: ok });
  const bad = (s: string) => {
    const d = diagnoseAddress(s);
    assert.equal(d.ok, false);
    return (d as { message: string }).message;
  };
  assert.match(bad(""), /Paste a token address/);
  assert.match(bad("vitalik.eth"), /Names like that/);
  assert.match(bad(ok.slice(2)), /0x at the start is missing/);
  assert.match(bad("So11111111111111111111111111111111111111112"), /Solana/);
  assert.match(bad("0x12g4"), /Character 5 is "g"/);
  assert.match(bad("0x1234"), /Too short/);
  assert.match(bad(ok + "00"), /Too long/);
});

test("dollars, prices and changes", () => {
  assert.equal(fmtUsd(2962.8), "$2.96K");
  assert.equal(fmtUsd(12.3), "$12.30");
  assert.equal(fmtUsd(0.004), "<$0.01");
  assert.equal(fmtUsd(null), "--");
  assert.equal(fmtPrice(0.000014814029), "$0.0₄1481");
  assert.equal(fmtPrice(0.0123456), "$0.01235");
  assert.equal(fmtPrice(0.99999), "$1.00");
  assert.equal(fmtPrice(91.754), "$91.75");
  assert.equal(fmtPrice(6.17522469e-10), "$0.0₉6175");
  assert.equal(fmtPrice(null), "--");
  assert.equal(fmtChange(-16.42), "-16.42%");
  assert.equal(fmtChange(0.001), "0.00%");
  assert.equal(fmtChange(4806), "+4806%");
  assert.equal(fmtLeftShort(71 * 86400 + 4 * 3600), "71d 4h");
  assert.equal(fmtLeftShort(800 * 86400), "2y 2mo");
});
