import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOkxPage, tokensOfPools, usableLogo } from "../lib/market.ts";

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
