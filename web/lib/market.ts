import { getAddress, isAddress, type Address } from "viem";

/**
 * Market numbers and logos for X Layer tokens. One token is read from OKX, then GeckoTerminal. Lists are read from GeckoTerminal, 30 tokens a call:
 * OKX has a page per token and answers about 15 in a row. Nothing here is estimated: a number the source does not give stays null.
 */
export type Market = {
  source: "OKX" | "GeckoTerminal";
  priceUsd: number | null;
  /** percent over 1 hour */
  change1h: number | null;
  /** percent over 24 hours */
  change24h: number | null;
  marketCapUsd: number | null;
  /** price times total supply: a different number from market cap, so it is never shown as one */
  fdvUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  holders: number | null;
  /** share of supply held by the ten largest wallets, in percent */
  top10Percent: number | null;
  /** share of supply in the wallet that made the token, in percent */
  devPercent: number | null;
};

const GECKO = "https://api.geckoterminal.com/api/v2";
const NETWORK = "x-layer";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** OKX and GeckoTerminal both write 0 for a token nobody has traded. */
const positive = (v: unknown) => {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
};

async function getJson(url: string, revalidate: number): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000), next: { revalidate } });
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The token record inside OKX's public token page, or null when the page has none for this address. */
export function parseOkxPage(html: string, address: string): Record<string, unknown> | null {
  const m = html.match(/__INIT_STATE__\.appContext = parseData\(("(?:[^"\\]|\\.)*")/);
  if (!m) return null;
  try {
    const info = JSON.parse(JSON.parse(m[1]))?.appContext?.initialProps?.latestInfo;
    return info && String(info.tokenContractAddress).toLowerCase() === address.toLowerCase() ? info : null;
  } catch {
    return null;
  }
}

type OkxInfo = Record<string, unknown>;
const OKX_KEPT_MS = 180_000;
const okxSeen = new Map<Address, { until: number; info: Promise<OkxInfo | null> }>();

/** When OKX has had enough requests it answers 200 with an empty page, so only a page with the token in it is kept. */
function okxInfo(address: Address): Promise<OkxInfo | null> {
  const seen = okxSeen.get(address);
  if (seen && Date.now() < seen.until) return seen.info;
  const info = fetch(`https://web3.okx.com/token/x-layer/${address.toLowerCase()}`, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(6000) })
    .then(async (r) => (r.ok ? parseOkxPage(await r.text(), address) : null))
    .catch(() => null);
  if (okxSeen.size > 500) okxSeen.clear();
  const entry = { until: Date.now() + OKX_KEPT_MS, info };
  okxSeen.set(address, entry);
  void info.then((i) => i === null && okxSeen.get(address) === entry && okxSeen.delete(address));
  return info;
}

type GeckoItem = { id: string; type: string; attributes: Record<string, unknown>; relationships?: Record<string, { data?: { id: string } | { id: string }[] }> };
const items = (v: unknown) => (Array.isArray(v) ? (v as GeckoItem[]) : []);
const at = (o: unknown, k: string) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined);
const idAddress = (id: string) => id.slice(id.indexOf("_") + 1);

/** A token as the lists show it. */
export type Listed = Market & { /** unix seconds its first known pool opened, as close to an age as the sources get */ openedAt: number | null; /** its deepest pool */ pool: string | null; /** trades in its pools over 24 hours */ buys24h: number | null; sells24h: number | null };

/** Logo links seen in list answers, so a page of logos does not need a page read each. */
const logoSeen = new Map<Address, string>();
const noteLogo = (address: Address, url: unknown) => {
  const logo = usableLogo(url);
  if (logo) logoSeen.set(address, logo);
};

/** GeckoTerminal's answer for up to 30 tokens with their pools. */
export function parseListed(d: Record<string, unknown> | null): Map<Address, Listed> {
  const out = new Map<Address, Listed>();
  const pools = new Map(items(d?.included).map((p) => [p.id, p]));
  for (const t of items(d?.data)) {
    const a = t.attributes;
    const own = ((t.relationships?.top_pools?.data as { id: string }[] | undefined) ?? []).flatMap((p): GeckoItem[] => (pools.has(p.id) ? [pools.get(p.id)!] : []));
    // a pool's change is its base token's change, so it only describes this token when this token is the base
    const isBase = (p: GeckoItem) => (p.relationships?.base_token?.data as { id: string } | undefined)?.id === t.id;
    const top = own[0] && isBase(own[0]) ? own[0].attributes : undefined;
    const opened = own.map((p) => Date.parse(String(p.attributes.pool_created_at)) / 1000).filter(Number.isFinite);
    // buying the other side of a pool is selling this one
    const count = (ofBase: string, ofQuote: string) => (own.length ? own.reduce((n, p) => n + (num(at(at(p.attributes.transactions, "h24"), isBase(p) ? ofBase : ofQuote)) ?? 0), 0) : null);
    const address = getAddress(String(a.address));
    noteLogo(address, a.image_url);
    out.set(address, {
      source: "GeckoTerminal",
      priceUsd: positive(a.price_usd),
      change1h: num(at(top?.price_change_percentage, "h1")),
      change24h: num(at(top?.price_change_percentage, "h24")),
      marketCapUsd: positive(a.market_cap_usd),
      fdvUsd: positive(a.fdv_usd),
      liquidityUsd: positive(a.total_reserve_in_usd),
      volume24hUsd: num(at(a.volume_usd, "h24")),
      holders: null,
      top10Percent: null,
      devPercent: null,
      openedAt: opened.length ? Math.min(...opened) : null,
      pool: own[0] ? String(own[0].attributes.address) : null,
      buys24h: count("buys", "sells"),
      sells24h: count("sells", "buys"),
    });
  }
  return out;
}

/** The same facts from a listing of pools, for each token that is the base of one. The first pool listed for a token sets its price. */
export function listedOfPools(pages: (Record<string, unknown> | null)[]): Map<Address, Listed> {
  const byToken = new Map<Address, Map<string, GeckoItem>>();
  for (const p of pages.flatMap((d) => items(d?.data))) {
    const raw = idAddress((p.relationships?.base_token?.data as { id: string } | undefined)?.id ?? "");
    if (!isAddress(raw, { strict: false })) continue;
    const own = byToken.get(getAddress(raw)) ?? new Map<string, GeckoItem>();
    if (!own.has(p.id)) own.set(p.id, p);
    byToken.set(getAddress(raw), own);
  }
  return new Map(
    [...byToken].map(([address, own]): [Address, Listed] => {
      const all = [...own.values()].map((p) => p.attributes);
      const sum = (pick: (a: Record<string, unknown>) => unknown) => all.reduce((n, a) => n + (num(pick(a)) ?? 0), 0);
      const opened = all.map((a) => Date.parse(String(a.pool_created_at)) / 1000).filter(Number.isFinite);
      const top = all[0];
      return [
        address,
        {
          source: "GeckoTerminal",
          priceUsd: positive(top.base_token_price_usd),
          change1h: num(at(top.price_change_percentage, "h1")),
          change24h: num(at(top.price_change_percentage, "h24")),
          marketCapUsd: positive(top.market_cap_usd),
          fdvUsd: positive(top.fdv_usd),
          liquidityUsd: positive(sum((a) => a.reserve_in_usd)),
          volume24hUsd: sum((a) => at(a.volume_usd, "h24")),
          holders: null,
          top10Percent: null,
          devPercent: null,
          openedAt: opened.length ? Math.min(...opened) : null,
          pool: String(top.address),
          buys24h: sum((a) => at(at(a.transactions, "h24"), "buys")),
          sells24h: sum((a) => at(at(a.transactions, "h24"), "sells")),
        },
      ];
    }),
  );
}

/** How many tokens OKX is asked for when GeckoTerminal is silent: it stops answering at about 15. */
const OKX_AT_MOST = 12;
/** And this long for all of them: the board, and the wizard's list of coins behind it, must not wait for a silent source. */
const OKX_MS = 3000;

/**
 * Any number of tokens, the same source for each of them whatever its place in the list.
 * known is what another call already said about some of them: it stands in when this one is refused. OKX fills in the ones still without a price.
 */
export async function readListed(addresses: Address[], known: Map<Address, Listed> = new Map()): Promise<Map<Address, Listed>> {
  const chunks = Array.from({ length: Math.ceil(addresses.length / 30) }, (_, i) => addresses.slice(i * 30, i * 30 + 30));
  const found = await Promise.all(chunks.map((part) => getJson(`${GECKO}/networks/${NETWORK}/tokens/multi/${part.map((a) => a.toLowerCase()).join(",")}?include=top_pools`, 60)));
  const out = new Map(found.flatMap((d) => [...parseListed(d)]));
  for (const a of addresses) if (!out.has(a) && known.has(a)) out.set(a, known.get(a)!);
  let open = true;
  const okx = Promise.all(
    addresses
      .filter((a) => !out.get(a)?.priceUsd)
      .slice(0, OKX_AT_MOST)
      .map(async (a) => {
        const m = fromOkx(await okxInfo(a));
        if (m && open) out.set(a, { ...{ openedAt: null, pool: null, buys24h: null, sells24h: null, ...out.get(a) }, ...m });
      }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([okx, new Promise((done) => (timer = setTimeout(done, OKX_MS)))]);
  clearTimeout(timer);
  open = false;
  return out;
}

function fromOkx(o: Record<string, unknown> | null): Market | null {
  if (!o || positive(o.price) === null) return null;
  return {
    source: "OKX",
    priceUsd: positive(o.price),
    change1h: num(o.change1H),
    change24h: num(o.change),
    marketCapUsd: positive(o.marketCap),
    fdvUsd: null,
    liquidityUsd: positive(o.liquidity),
    volume24hUsd: num(o.volume),
    holders: positive(o.holders),
    top10Percent: positive(o.top10HoldAmountPercentage),
    // a ratio, unlike the line above, which OKX gives in percent
    devPercent: num(o.devHoldingRatio) === null ? null : num(o.devHoldingRatio)! * 100,
  };
}

/** One token: OKX, which also knows holders, then GeckoTerminal. */
export const readMarket = async (address: Address): Promise<Market | null> => fromOkx(await okxInfo(address)) ?? (await readListed([address])).get(address) ?? null;

/** Hosts a logo may come from. Anything else a listing points at is ignored. */
const LOGO_HOSTS = new Set(["web3.okx.com", "static.okx.com", "static.oklink.com", "coin-images.coingecko.com", "assets.coingecko.com", "assets.geckoterminal.com"]);

export function usableLogo(v: unknown): string | null {
  if (typeof v !== "string" || v.includes("default-logo") || v.includes("196-null")) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && LOGO_HOSTS.has(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}

const RASTER = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_LOGO = 2_000_000;
export type Logo = { bytes: ArrayBuffer; type: string };

async function fetchLogo(url: string): Promise<Logo | null> {
  try {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(6000), next: { revalidate: 86_400 } });
    const type = (r.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!r.ok || !RASTER.has(type)) return null;
    const bytes = await r.arrayBuffer();
    return bytes.byteLength > 0 && bytes.byteLength <= MAX_LOGO ? { bytes, type } : null;
  } catch {
    return null;
  }
}

/** The token's real logo: the one a list already named, then OKX's, then GeckoTerminal's (which carries CoinGecko's). Null means nobody lists one. DexScreener and Trust Wallet do not cover X Layer. */
export async function readLogo(address: Address): Promise<Logo | null> {
  const seen = logoSeen.get(address);
  const known = seen && (await fetchLogo(seen));
  if (known) return known;
  const o = await okxInfo(address);
  const okxLogo = usableLogo(o?.tokenLargeLogoUrl) ?? usableLogo(o?.tokenLogoUrl);
  const logo = okxLogo && (await fetchLogo(okxLogo));
  if (logo) return logo;
  const d = await getJson(`${GECKO}/networks/${NETWORK}/tokens/${address.toLowerCase()}`, 3600);
  const geckoLogo = usableLogo(at(at(d?.data, "attributes"), "image_url"));
  return geckoLogo ? fetchLogo(geckoLogo) : null;
}

export type TokenHit = { address: Address; symbol: string; name: string; decimals: number | null; liquidityUsd: number };

/** Unique tokens of a pool listing, the deepest pool of each giving its liquidity. */
export function tokensOfPools(d: Record<string, unknown> | null): TokenHit[] {
  const info = new Map(items(d?.included).map((t) => [t.id, t.attributes]));
  for (const [id, t] of info) if (isAddress(idAddress(id), { strict: false })) noteLogo(getAddress(idAddress(id)), t.image_url);
  const hits = new Map<Address, TokenHit>();
  for (const p of items(d?.data)) {
    for (const side of ["base_token", "quote_token"]) {
      const id = (p.relationships?.[side]?.data as { id: string } | undefined)?.id;
      const raw = id ? idAddress(id) : "";
      const t = id ? info.get(id) : undefined;
      if (!t || !isAddress(raw, { strict: false }) || /^0x0{40}$/.test(raw)) continue;
      const address = getAddress(raw);
      const liquidityUsd = num(p.attributes.reserve_in_usd) ?? 0;
      const seen = hits.get(address);
      if (!seen || seen.liquidityUsd < liquidityUsd) hits.set(address, { address, symbol: String(t.symbol ?? ""), name: String(t.name ?? ""), decimals: num(t.decimals), liquidityUsd });
    }
  }
  return [...hits.values()];
}

/** Tokens on X Layer whose ticker or name matches, deepest liquidity first so copycats sink. */
export async function searchTokens(q: string): Promise<TokenHit[]> {
  const d = await getJson(`${GECKO}/search/pools?${new URLSearchParams({ query: q, network: NETWORK, include: "base_token,quote_token" })}`, 60);
  const needle = q.toLowerCase();
  return tokensOfPools(d)
    .filter((t) => t.symbol.toLowerCase().includes(needle) || t.name.toLowerCase().includes(needle))
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    .slice(0, 8);
}

/** The busiest pools on X Layer: two pages by volume and the trending one. */
const busyPools = () =>
  Promise.all([
    ...[1, 2].map((p) => getJson(`${GECKO}/networks/${NETWORK}/pools?sort=h24_volume_usd_desc&include=base_token,quote_token&page=${p}`, 300)),
    getJson(`${GECKO}/networks/${NETWORK}/trending_pools?include=base_token,quote_token`, 120),
  ]);

/** The most traded tokens on X Layer: what the wizard looks for in a connected wallet. */
export async function activeTokens(): Promise<TokenHit[]> {
  return hitsOf(await busyPools());
}

function hitsOf(pages: (Record<string, unknown> | null)[]): TokenHit[] {
  const hits = new Map<Address, TokenHit>();
  for (const t of pages.flatMap(tokensOfPools)) if (!hits.has(t.address)) hits.set(t.address, t);
  return [...hits.values()];
}

/** Dollars, wrapped majors and tokenised stocks: nobody asks whether their dev can dump, so they stay off the coin lists. */
export const isMajor = (symbol: string) => /USD|^(W?OKB|DAI|x?(BTC|ETH|SOL)|W(BTC|ETH)|w[A-Z]{1,5}x|v4[A-Z]{1,5})$/.test(symbol.replace("\u20ae", "T").replace(/^x(?=USD)/, ""));

/** Coins people trade on X Layer right now, the busiest pools first, with what the listing says about each. Empty when GeckoTerminal does not answer. */
export async function trendingCoins(): Promise<{ coins: TokenHit[]; listed: Map<Address, Listed> }> {
  const pages = await busyPools();
  return { coins: hitsOf(pages).filter((t) => t.symbol && !isMajor(t.symbol)).slice(0, 30), listed: listedOfPools(pages) };
}

export const BARS = { "1m": ["1m", "minute", 1], "5m": ["5m", "minute", 5], "15m": ["15m", "minute", 15], "1h": ["1H", "hour", 1], "4h": ["4H", "hour", 4], "1d": ["1D", "day", 1] } as const;
export type Bar = keyof typeof BARS;
/** time in seconds, open, high, low, close, volume in dollars */
export type Candle = [number, number, number, number, number, number];

/** Oldest first, one per time, numbers only: what a chart can draw. */
export function toCandles(rows: unknown, pick: (r: unknown[]) => unknown[]): Candle[] {
  const seen = new Map<number, Candle>();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(r)) continue;
    const c = pick(r).map(Number);
    if (c.length === 6 && c.every(Number.isFinite) && c[3] > 0) seen.set(c[0], c as Candle);
  }
  return [...seen.values()].sort((a, b) => a[0] - b[0]);
}

/** Real candles from OKX, the source the prices come from, or from the token's deepest pool on GeckoTerminal. */
export async function readCandles(address: Address, bar: Bar): Promise<{ source: Market["source"]; candles: Candle[] } | null> {
  const [okx, unit, step] = BARS[bar];
  const o = await getJson(`https://web3.okx.com/priapi/v5/dex/token/market/dex-token-hlc-candles?chainId=196&address=${address.toLowerCase()}&bar=${okx}&limit=300`, 30);
  const own = toCandles(o?.data, (r) => [Number(r[0]) / 1000, r[1], r[2], r[3], r[4], r[6]]);
  if (own.length) return { source: "OKX", candles: own };
  const pool = (await readListed([address])).get(address)?.pool;
  if (!pool) return null;
  const g = await getJson(`${GECKO}/networks/${NETWORK}/pools/${pool}/ohlcv/${unit}?aggregate=${step}&limit=300&currency=usd&token=${address.toLowerCase()}`, 60);
  const candles = toCandles(at(at(at(g, "data"), "attributes"), "ohlcv_list"), (r) => r);
  return candles.length ? { source: "GeckoTerminal", candles } : null;
}

export type Trade = { at: number; buy: boolean; usd: number; amount: number; price: number; wallet: string; tx: string };

/** Trades of one token in its deepest pool, newest first. A trade is a buy when this token is what came out. */
export function toTrades(d: Record<string, unknown> | null, address: string): Trade[] {
  const me = address.toLowerCase();
  return items(d?.data).flatMap(({ attributes: a }): Trade[] => {
    const buy = String(a.to_token_address).toLowerCase() === me;
    if (!buy && String(a.from_token_address).toLowerCase() !== me) return [];
    const t = { at: Date.parse(String(a.block_timestamp)) / 1000, buy, usd: Number(a.volume_in_usd), amount: Number(buy ? a.to_token_amount : a.from_token_amount), price: Number(buy ? a.price_to_in_usd : a.price_from_in_usd), wallet: String(a.tx_from_address), tx: String(a.tx_hash) };
    return [t.at, t.usd, t.amount, t.price].every(Number.isFinite) && isAddress(t.wallet) && /^0x[0-9a-f]{64}$/i.test(t.tx) ? [t] : [];
  });
}

/** Null when no pool is known or the source did not answer. */
export async function readTrades(address: Address): Promise<Trade[] | null> {
  const pool = (await readListed([address])).get(address)?.pool;
  const d = pool ? await getJson(`${GECKO}/networks/${NETWORK}/pools/${pool}/trades`, 30) : null;
  return d && toTrades(d, address).slice(0, 50);
}
