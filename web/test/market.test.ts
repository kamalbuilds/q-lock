import { test } from "node:test";
import assert from "node:assert/strict";
import { getAddress, type Address } from "viem";
import { isMajor, parseOkxPage, poolFacts, readMarkets, toCandles, tokensOfPools, toTrades, usableLogo } from "../lib/market.ts";

const A = "0xaCfC9277254f63Ede9C6Bb0521B20121C8654665";
const page = (o: unknown) => `<script>window.__INIT_STATE__.appContext = parseData(${JSON.stringify(JSON.stringify(o))}, 'appContext');</script>`;
const wrap = (latestInfo: unknown) => page({ appContext: { initialProps: { latestInfo } } });

test("reads the OKX record only for the token asked about", () => {
  const info = { tokenContractAddress: A.toLowerCase(), price: "0.1", tokenName: 'a "quoted" \\ name' };
  assert.deepEqual(parseOkxPage(wrap(info), A), info);
  assert.equal(parseOkxPage(wrap({ ...info, tokenContractAddress: "0x1" }), A), null);
  assert.equal(parseOkxPage("<html>changed</html>", A), null);
  assert.equal(parseOkxPage(page({}), A), null);
});

test("a logo must be https, from a known host, and not OKX's blank one", () => {
  assert.ok(usableLogo("https://web3.okx.com/cdn/web3/currency/token/large/x/type=default_90_0"));
  assert.equal(usableLogo("https://web3.okx.com/cdn/web3/currency/token/default-logo/token_custom_logo_default_L/type=default_350_0"), null);
  assert.equal(usableLogo("http://web3.okx.com/a.png"), null);
  assert.equal(usableLogo("https://evil.example/a.png"), null);
  assert.equal(usableLogo("https://web3.okx.com.evil.example/a.png"), null);
  assert.equal(usableLogo(null), null);
});

test("pools collapse to unique tokens with the deepest liquidity", () => {
  const pool = (base: string, usd: string) => ({ id: "p", type: "pool", attributes: { reserve_in_usd: usd }, relationships: { base_token: { data: { id: base } }, quote_token: { data: { id: "x-layer_0x0000000000000000000000000000000000000000" } } } });
  const id = `x-layer_${A.toLowerCase()}`;
  const hits = tokensOfPools({ data: [pool(id, "5"), pool(id, "9"), pool("x-layer_bad", "1")], included: [{ id, type: "token", attributes: { symbol: "IMOK", name: "IM OK", decimals: 18 } }] });
  assert.deepEqual(hits, [{ address: A, symbol: "IMOK", name: "IM OK", decimals: 18, liquidityUsd: 9 }]);
  assert.deepEqual(tokensOfPools(null), []);
});

/** Both sources up: OKX quotes $1 for every token it knows, GeckoTerminal $2. */
function upstream(okxKnows: (a: string) => boolean, gecko: Record<string, unknown> = {}) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input);
    if (url.hostname === "web3.okx.com") {
      const a = url.pathname.split("/").at(-1)!;
      return new Response(okxKnows(a) ? wrap({ tokenContractAddress: a, price: "1", marketCap: "500" }) : "");
    }
    const asked = url.pathname.split("/").at(-1)!.split(",");
    return Response.json({ data: asked.map((address) => ({ id: `x-layer_${address}`, type: "token", attributes: { address, price_usd: "2", ...gecko } })) });
  }) as typeof fetch;
  return () => void (globalThis.fetch = real);
}

test("a token's price comes from the same source alone or anywhere in a long list", async () => {
  const restore = upstream(() => true);
  try {
    const many = Array.from({ length: 40 }, (_, i): Address => getAddress(`0x${(i + 1).toString(16).padStart(40, "0")}`));
    const list = await readMarkets(many);
    const alone = await readMarkets([many[39]]);
    assert.equal(list.size, 40);
    assert.ok([...list.values()].every((m) => m.source === "OKX" && m.priceUsd === 1));
    assert.deepEqual(list.get(many[39]), alone.get(many[39]));
  } finally {
    restore();
  }
});

test("a fully diluted value is never reported as market cap", async () => {
  const restore = upstream(() => false, { market_cap_usd: null, fdv_usd: "90000000" });
  try {
    const m = (await readMarkets([A])).get(A)!;
    assert.equal(m.source, "GeckoTerminal");
    assert.equal(m.marketCapUsd, null);
    assert.equal(m.fdvUsd, 90_000_000);
  } finally {
    restore();
  }
});

test("coins are told apart from dollars, wrapped majors and tokenised stocks", () => {
  for (const s of ["USDC", "USDG", "USD\u20ae0", "USDe", "xUSDT", "WOKB", "OKB", "xBTC", "xETH", "xSOL", "wQQQx", "wSPCXx", "wNVDAx", "v4CRCL"]) assert.ok(isMajor(s), s);
  for (const s of ["XENO", "\u91cf\u5b50\u732b", "STAR", "LAIKA", "\u4e07\u4e8bOK", "FADE", "X0100", "XLIQ", "XDOG", "ONE", "IMOK", "wojak", "SOLAR"]) assert.ok(!isMajor(s), s);
});

test("candles come out oldest first, unique and numeric", () => {
  const rows = [["3000", "1", "2", "0.5", "1.5", "9", "90"], ["2000", "1", "2", "0.5", "1.5", "9", "80"], ["2000", "1", "2", "0.5", "1.5", "9", "80"], ["1000", "x", "2", "1", "1", "1", "1"], ["500", "0", "0", "0", "0", "0", "0"], null];
  assert.deepEqual(toCandles(rows, (r) => [Number(r[0]) / 1000, r[1], r[2], r[3], r[4], r[6]]), [[2, 1, 2, 0.5, 1.5, 80], [3, 1, 2, 0.5, 1.5, 90]]);
  assert.deepEqual(toCandles(undefined, (r) => r), []);
});

test("a trade is a buy when the token comes out of the pool, whichever side of it the token is", () => {
  const W = `0x${"1".repeat(40)}`;
  const trade = (from: string, to: string) => ({ attributes: { block_timestamp: "2027-01-02T00:00:00Z", tx_hash: `0x${"a".repeat(64)}`, tx_from_address: W, from_token_address: from, to_token_address: to, from_token_amount: "10", to_token_amount: "20", price_from_in_usd: "2", price_to_in_usd: "1", volume_in_usd: "20" } });
  const [buy, sell] = toTrades({ data: [trade(W, A.toLowerCase()), trade(A, W), trade(W, W), { attributes: {} }] }, A);
  assert.deepEqual([buy.buy, buy.amount, buy.price, sell.buy, sell.amount, sell.price], [true, 20, 1, false, 10, 2]);
  assert.equal(toTrades({ data: [trade(W, A), trade(W, W), { attributes: {} }] }, A).length, 1);
  assert.deepEqual(toTrades(null, A), []);
});

test("a token's age is its earliest pool, its pool the deepest one listed", () => {
  const d = { data: [{ id: "t", type: "token", attributes: { address: A }, relationships: { top_pools: { data: [{ id: "deep" }, { id: "old" }] } } }], included: [{ id: "deep", type: "pool", attributes: { address: "0xdeep", pool_created_at: "2026-12-31T00:00:00Z" } }, { id: "old", type: "pool", attributes: { address: "0xold", pool_created_at: "2026-12-30T00:00:00Z" } }] };
  assert.deepEqual(poolFacts(d).get(A), { pool: "0xdeep", openedAt: Date.parse("2026-12-30T00:00:00Z") / 1000 });
  assert.equal(poolFacts(null).size, 0);
});
