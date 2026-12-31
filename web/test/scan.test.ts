// Live test against X Layer mainnet (chain 196). Needs network. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, erc20Abi, formatUnits, http } from "viem";
import { xLayer } from "viem/chains";
import { scanToken, ScanError, type Field } from "../lib/scan.ts";
import { GET } from "../app/api/v1/token/[ca]/route.ts";

const rpc = createPublicClient({ chain: xLayer, transport: http() });

const WOKB = "0xe538905cf8410324e03a5a23c1c177a474d59b2b";
const USDT0 = "0x779ded0c9e1022225f8e0630b35a9b54be713736"; // 6 decimals
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11"; // contract, not a token
const DEAD = "0x000000000000000000000000000000000000dEaD"; // no code

const val = <T>(f: Field<T>, what: string): T => {
  assert.notEqual(f.value, null, `${what} is null: ${"reason" in f ? f.reason : ""}`);
  return f.value as T;
};

// Every field is a value with its source, or null with source and reason. Nothing else.
function shape(s: Awaited<ReturnType<typeof scanToken>>) {
  for (const k of ["name", "symbol", "decimals", "totalSupply"] as const) {
    const f = s[k] as Field<unknown>;
    assert.ok(f.source, `${k}: no source`);
    if (f.value === null) assert.ok("reason" in f && f.reason, `${k}: null without reason`);
    else assert.ok(!("reason" in f), `${k}: value with a reason`);
  }
}

for (const [label, address, name, symbol, decimals] of [
  ["WOKB", WOKB, "Wrapped OKB", "WOKB", 18],
  ["USDT0", USDT0, undefined, "USD₮0", 6],
] as const) {
  test(`reads ${label} and matches a separate call path at the same block`, async () => {
    const s = await scanToken(address);
    shape(s);
    assert.equal(s.chainId, 196);
    assert.equal(s.address.toLowerCase(), address);
    if (name) assert.equal(val(s.name, "name"), name);
    assert.equal(val(s.symbol, "symbol"), symbol);
    assert.equal(val(s.decimals, "decimals"), decimals);
    const blockNumber = BigInt(s.block);
    const supply = await rpc.readContract({ address: s.address, abi: erc20Abi, functionName: "totalSupply", blockNumber });
    assert.equal(val(s.totalSupply, "totalSupply").raw, supply.toString());
    assert.equal(val(s.totalSupply, "totalSupply").formatted, formatUnits(supply, val(s.decimals, "decimals")));
  });
}

test("not a token", async () => {
  await assert.rejects(scanToken(MULTICALL3), (e) => e instanceof ScanError && e.code === "not_erc20");
  await assert.rejects(scanToken(DEAD), (e) => e instanceof ScanError && e.code === "not_a_contract");
  await assert.rejects(scanToken("0x1234"), (e) => e instanceof ScanError && e.code === "invalid_address");
  await assert.rejects(scanToken(USDT0.slice(0, 10) + USDT0.slice(10).toUpperCase()), (e) => e instanceof ScanError && e.code === "invalid_address", "bad checksum");
});

test("route", async () => {
  const call = async (ca: string) => {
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
