import { test } from "node:test";
import assert from "node:assert/strict";
import { getAddress, type Address } from "viem";
import { busiestCoins, busiestOf, isMajor, parseListed, parseOkxPage, readListed, readMarket, sameTicker, tokensOfPools, usableLogo } from "../lib/market.ts";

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

test("a copycat with the thinnest pool is still named, however many coins match", async () => {
  const real = globalThis.fetch;
  const at = (i: number) => getAddress(`0x${String(i + 1).padStart(40, "0")}`);
  const coins = Array.from({ length: 12 }, (_, i) => ({ id: `x-layer_${at(i)}`, symbol: i === 0 || i === 11 ? "XENO" : `XENO${i}`, usd: String(1000 - i) }));
  globalThis.fetch = (async () =>
    Response.json({
      data: coins.map((c) => ({ id: c.id, type: "pool", attributes: { reserve_in_usd: c.usd }, relationships: { base_token: { data: { id: c.id } } } })),
      included: coins.map((c) => ({ id: c.id, type: "token", attributes: { symbol: c.symbol, name: c.symbol, decimals: 18 } })),
    })) as unknown as typeof fetch;
  try {
    assert.deepEqual((await sameTicker("XENO", at(0)))?.map((t) => t.address), [at(11)]);
  } finally {
    globalThis.fetch = real;
  }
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

const nth = (i: number): Address => getAddress(`0x${i.toString(16).padStart(40, "0")}`);

test("a list takes every token from one source, whatever its place in the list", async () => {
  const restore = upstream(() => true);
  try {
    const many = Array.from({ length: 40 }, (_, i) => nth(i + 1));
    const list = await readListed(many);
    assert.equal(list.size, 40);
    assert.ok([...list.values()].every((m) => m.source === "GeckoTerminal" && m.priceUsd === 2));
    assert.deepEqual(list.get(many[39]), (await readListed([many[39]])).get(many[39]));
  } finally {
    restore();
  }
});

test("when the list call is refused, OKX fills in, and never for more than it answers", async () => {
  const real = globalThis.fetch;
  let okxAsked = 0;
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input);
    if (url.hostname !== "web3.okx.com") return new Response("slow down", { status: 429 });
    okxAsked++;
    return new Response(wrap({ tokenContractAddress: url.pathname.split("/").at(-1), price: "1", liquidity: "20" }));
  }) as typeof fetch;
  try {
    const got = await readListed(Array.from({ length: 30 }, (_, i) => nth(i + 50)));
    assert.deepEqual(got.get(nth(51)), { source: "OKX", priceUsd: 1, liquidityUsd: 20, volumeUsd: null });
    assert.equal(okxAsked, 12);
  } finally {
    globalThis.fetch = real;
  }
});

test("a silent OKX does not hold the list back", async (t) => {
  const real = globalThis.fetch;
  let asked!: () => void;
  const okxAsked = new Promise<void>((done) => (asked = done));
  globalThis.fetch = (async (input: string) => {
    if (new URL(input).hostname !== "web3.okx.com") return new Response("", { status: 429 });
    asked();
    return new Promise(() => {});
  }) as typeof fetch;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const list = readListed([nth(700), nth(701)]);
    await okxAsked;
    await new Promise(setImmediate);
    t.mock.timers.tick(3000);
    assert.equal((await list).size, 0);
  } finally {
    globalThis.fetch = real;
  }
});

test("one token has the board's source, and OKX only when that one is silent", async () => {
  const real = globalThis.fetch;
  let gecko = true;
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input);
    const a = url.pathname.split("/").at(-1)!;
    if (url.hostname === "web3.okx.com") return new Response(wrap({ tokenContractAddress: a, price: "1" }));
    return gecko ? Response.json({ data: [{ id: "t", type: "token", attributes: { address: a, price_usd: "2" } }] }) : new Response("", { status: 429 });
  }) as typeof fetch;
  try {
    assert.equal((await readMarket(nth(900)))?.source, "GeckoTerminal");
    gecko = false;
    assert.equal((await readMarket(nth(900)))?.source, "OKX");
  } finally {
    globalThis.fetch = real;
  }
});

test("the busiest coins add up every pool once, and leave out dollars, majors and stocks", () => {
  const [X, Y, USD] = [nth(11), nth(12), nth(13)].map((a) => `x-layer_${a.toLowerCase()}`);
  const pool = (id: string, base: string, quote: string, usd: string) => ({ id, type: "pool", attributes: { volume_usd: { h24: usd } }, relationships: { base_token: { data: { id: base } }, quote_token: { data: { id: quote } } } });
  const included = [[X, "XENO"], [Y, "STAR"], [USD, "USD\u20ae0"]].map(([id, symbol]) => ({ id, type: "token", attributes: { symbol } }));
  const pages = [{ data: [pool("a", X, USD, "60"), pool("b", Y, USD, "100")], included }, { data: [pool("b", Y, USD, "100"), pool("c", X, USD, "50")], included }];
  assert.deepEqual(busiestOf(pages, 5).map((c) => c.symbol), ["XENO", "STAR"], "110 against 100, not 200");
  assert.equal(busiestOf(pages, 1).length, 1);
  for (const s of ["USDC", "USDe", "xUSDT", "WOKB", "OKB", "xBTC", "xETH", "wQQQx", "v4CRCL"]) assert.ok(isMajor(s), s);
  for (const s of ["XENO", "\u91cf\u5b50\u732b", "LAIKA", "X0100", "XDOG", "ONE", "wojak", "SOLAR"]) assert.ok(!isMajor(s), s);
});

test("half a list of pools never names the busiest coins", async () => {
  const real = globalThis.fetch;
  let down = 0;
  globalThis.fetch = (async (input: string) => {
    const page = new URL(input).searchParams.get("page");
    if (down === 2 || (down === 1 && page === "2")) return new Response("", { status: 429 });
    const id = `x-layer_${nth(Number(page) + 20).toLowerCase()}`;
    return Response.json({ data: [{ id: `p${page}`, type: "pool", attributes: { volume_usd: { h24: "5" } }, relationships: { base_token: { data: { id } } } }], included: [{ id, type: "token", attributes: { symbol: `C${page}` } }] });
  }) as typeof fetch;
  try {
    down = 1;
    assert.deepEqual(await busiestCoins(5), []);
    down = 0;
    const full = await busiestCoins(5);
    assert.deepEqual(full.map((c) => c.symbol), ["C1", "C2"]);
    down = 2;
    assert.deepEqual(await busiestCoins(5), [], "half a list names the wrong coins");
  } finally {
    globalThis.fetch = real;
  }
});

test("a price or a pool of zero means nobody reports one", () => {
  const d = { data: [{ id: "t", type: "token", attributes: { address: A, price_usd: "0", total_reserve_in_usd: "0" } }] };
  assert.deepEqual(parseListed(d).get(A), { source: "GeckoTerminal", priceUsd: null, liquidityUsd: null, volumeUsd: null });
  assert.equal(parseListed(null).size, 0);
});
