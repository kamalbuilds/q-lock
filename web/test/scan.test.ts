// Live test against X Layer mainnet (chain 196). Needs network. Run: npm test
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { createPublicClient, erc20Abi, http } from "viem";
import { xLayer } from "viem/chains";
import { scanToken, ScanError, type Field, type TokenScan } from "../lib/scan.ts";
import { GET } from "../app/api/v1/token/[ca]/route.ts";

// GeckoTerminal's free tier answered 429 after about 6 calls in a minute (measured), and a scan makes 3, so scans are spaced.
let lastScan = 0;
async function scanPaced(address: string) {
  await sleep(Math.max(0, lastScan + 35_000 - Date.now()));
  lastScan = Date.now();
  return scanToken(address);
}

const rpc = createPublicClient({ chain: xLayer, transport: http() });

const WOKB = "0xe538905cf8410324e03a5a23c1c177a474d59b2b"; // large, since 2024
const USDT0 = "0x779ded0c9e1022225f8e0630b35a9b54be713736"; // large stablecoin, 6 decimals
const XENO = "0x69d144e18322b8e128c881f0947c76d4001fc9e9"; // mid cap, launched Dec 2026
const CLM = "0xf1b4610782a2d7fa417d65623e09cb012cf43e17"; // small, new pool
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11"; // contract, not a token
const DEAD = "0x000000000000000000000000000000000000dEaD"; // no code

const FIELDS = ["name", "symbol", "decimals", "totalSupply", "priceUsd", "liquidityUsd", "volume24hUsd", "top10HolderPercent", "contractAge"] as const;

// A field is either a value with its source, or null with source and reason. Nothing else.
function shape(s: TokenScan) {
  for (const k of FIELDS) {
    const f = s[k] as Field<unknown>;
    assert.ok(f.source, `${k}: no source`);
    if (f.value === null) assert.ok("reason" in f && f.reason, `${k}: null without reason`);
    else assert.ok(!("reason" in f), `${k}: value with a reason`);
  }
}
const val = <T>(f: Field<T>, what: string): T => {
  assert.notEqual(f.value, null, `${what} is null: ${"reason" in f ? f.reason : ""}`);
  return f.value as T;
};

async function checkOnchain(address: string, s: TokenScan) {
  assert.equal(s.chainId, 196);
  assert.equal(s.address.toLowerCase(), address.toLowerCase());
  // total supply and decimals re-read through a separate call path at the same block
  const blockNumber = BigInt(s.block);
  const [supply, decimals] = await Promise.all([
    rpc.readContract({ address: s.address, abi: erc20Abi, functionName: "totalSupply", blockNumber }),
    rpc.readContract({ address: s.address, abi: erc20Abi, functionName: "decimals", blockNumber }),
  ]);
  assert.equal(val(s.totalSupply, "totalSupply").raw, supply.toString());
  assert.equal(val(s.decimals, "decimals"), decimals);
  // creation block is the first block with code, and its timestamp matches the chain
  const age = val(s.contractAge, "contractAge");
  const created = BigInt(age.createdBlock);
  assert.ok((await rpc.getCode({ address: s.address, blockNumber: created }))?.length, "no code at createdBlock");
  assert.equal(await rpc.getCode({ address: s.address, blockNumber: created - 1n }), undefined, "code already at createdBlock - 1");
  const ts = (await rpc.getBlock({ blockNumber: created })).timestamp;
  assert.equal(age.createdAt, new Date(Number(ts) * 1000).toISOString());
  assert.ok(Math.abs(age.ageSeconds - (Date.now() / 1000 - Number(ts))) < 120, "ageSeconds off");
}

const num = (f: Field<number>, what: string) => {
  const v = val(f, what);
  assert.ok(Number.isFinite(v), `${what} not finite`);
  return v;
};

test("large: WOKB", async () => {
  const s = await scanPaced(WOKB);
  shape(s);
  await checkOnchain(WOKB, s);
  assert.equal(val(s.name, "name"), "Wrapped OKB");
  assert.equal(val(s.symbol, "symbol"), "WOKB");
  assert.equal(val(s.decimals, "decimals"), 18);
  const price = num(s.priceUsd, "price");
  assert.ok(price > 10 && price < 1000, `OKB price ${price}`);
  assert.ok(num(s.liquidityUsd, "liquidity") > 100_000);
  assert.ok(num(s.volume24hUsd, "volume") > 100_000);
  const top10 = num(s.top10HolderPercent, "top10");
  assert.ok(top10 > 0 && top10 <= 100, `top10 ${top10}`);
  assert.ok(val(s.contractAge, "age").createdAt.startsWith("2024-"));
});

test("large: USDT0 stablecoin", async () => {
  const s = await scanPaced(USDT0);
  shape(s);
  await checkOnchain(USDT0, s);
  assert.equal(val(s.symbol, "symbol"), "USD₮0");
  assert.equal(val(s.decimals, "decimals"), 6);
  const price = num(s.priceUsd, "price");
  assert.ok(price > 0.97 && price < 1.03, `stablecoin price ${price}`);
  assert.ok(num(s.liquidityUsd, "liquidity") > 100_000);
  assert.ok(num(s.volume24hUsd, "volume") > 0);
  const top10 = num(s.top10HolderPercent, "top10");
  assert.ok(top10 > 0 && top10 <= 100);
});

test("mid: XENO", async () => {
  const s = await scanPaced(XENO);
  shape(s);
  await checkOnchain(XENO, s);
  assert.equal(val(s.symbol, "symbol"), "XENO");
  assert.ok(num(s.priceUsd, "price") > 0);
  assert.ok(num(s.liquidityUsd, "liquidity") > 1_000);
  assert.ok(num(s.volume24hUsd, "volume") > 0);
  const top10 = num(s.top10HolderPercent, "top10");
  assert.ok(top10 > 0 && top10 <= 100);
  assert.ok(val(s.contractAge, "age").createdAt.startsWith("2026-12"));
});

test("small: CLM", async () => {
  const s = await scanPaced(CLM);
  shape(s);
  await checkOnchain(CLM, s);
  assert.ok(val(s.name, "name").length > 0);
  assert.ok(num(s.priceUsd, "price") > 0);
  assert.ok(num(s.liquidityUsd, "liquidity") > 0);
  // top 10 share of a brand new token may be unindexed: then it must say why, never 0
  if (s.top10HolderPercent.value !== null) assert.ok(s.top10HolderPercent.value > 0);
});

test("not a token", async () => {
  await assert.rejects(scanToken(MULTICALL3), (e) => e instanceof ScanError && e.code === "not_erc20");
  await assert.rejects(scanToken(DEAD), (e) => e instanceof ScanError && e.code === "not_a_contract");
  await assert.rejects(scanToken("0x1234"), (e) => e instanceof ScanError && e.code === "invalid_address");
  await assert.rejects(scanToken(USDT0.slice(0, 10) + USDT0.slice(10).toUpperCase()), (e) => e instanceof ScanError && e.code === "invalid_address", "bad checksum");
});

test("route", async () => {
  const call = async (ca: string) => {
    if (ca === USDT0) await sleep(Math.max(0, lastScan + 35_000 - Date.now()));
    const res = await GET(new Request(`http://x/api/v1/token/${ca}`), { params: Promise.resolve({ ca }) });
    return { status: res.status, body: await res.json() };
  };
  const ok = await call(USDT0);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.symbol.value, "USD₮0");
  assert.equal(ok.body.decimals.value, 6);
  assert.equal((await call(MULTICALL3)).status, 422);
  assert.equal((await call(DEAD)).status, 404);
  const bad = await call("nope");
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, "invalid_address");
});
