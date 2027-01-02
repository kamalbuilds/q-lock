import { getAddress, isAddress, type Address } from "viem";

/**
 * Prices and logos for X Layer tokens: a price says what a lock is worth, and everything else about the market is on OKX's own page. One token is read from OKX, then GeckoTerminal. Lists are read from GeckoTerminal, 30 tokens a call:
 * OKX has a page per token and answers about 15 in a row. Nothing here is estimated: a number the source does not give stays null.
 */
export type Market = {
  source: "OKX" | "GeckoTerminal";
  priceUsd: number | null;
  /** dollars in its pools, null when nobody reports it */
  liquidityUsd: number | null;
  /** dollars traded over 24 hours, null when nobody reports it */
  volumeUsd: number | null;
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

/** Logo links seen in list answers, so a page of logos does not need a page read each. */
const logoSeen = new Map<Address, string>();
const noteLogo = (address: Address, url: unknown) => {
  const logo = usableLogo(url);
  if (logo) logoSeen.set(address, logo);
};

/** GeckoTerminal's answer for up to 30 tokens. */
export function parseListed(d: Record<string, unknown> | null): Map<Address, Market> {
  const out = new Map<Address, Market>();
  for (const { attributes: a } of items(d?.data)) {
    const address = getAddress(String(a.address));
    noteLogo(address, a.image_url);
    out.set(address, { source: "GeckoTerminal", priceUsd: positive(a.price_usd), liquidityUsd: positive(a.total_reserve_in_usd), volumeUsd: num(at(a.volume_usd, "h24")) });
  }
  return out;
}

/** How many tokens OKX is asked for when GeckoTerminal is silent: it stops answering at about 15. */
const OKX_AT_MOST = 12;
/** And this long for all of them: the board, and the wizard's list of coins behind it, must not wait for a silent source. */
const OKX_MS = 3000;

/** Any number of tokens, the same source for each of them whatever its place in the list. OKX fills in the ones still without a price. */
export async function readListed(addresses: Address[]): Promise<Map<Address, Market>> {
  const chunks = Array.from({ length: Math.ceil(addresses.length / 30) }, (_, i) => addresses.slice(i * 30, i * 30 + 30));
  const found = await Promise.all(chunks.map((part) => getJson(`${GECKO}/networks/${NETWORK}/tokens/multi/${part.map((a) => a.toLowerCase()).join(",")}`, 60)));
  const out = new Map(found.flatMap((d) => [...parseListed(d)]));
  let open = true;
  const okx = Promise.all(
    addresses
      .filter((a) => !out.get(a)?.priceUsd)
      .slice(0, OKX_AT_MOST)
      .map(async (a) => {
        const m = fromOkx(await okxInfo(a));
        if (m && open) out.set(a, m);
      }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([okx, new Promise((done) => (timer = setTimeout(done, OKX_MS)))]);
  clearTimeout(timer);
  open = false;
  return out;
}

function fromOkx(o: Record<string, unknown> | null): Market | null {
  return o && positive(o.price) !== null ? { source: "OKX", priceUsd: positive(o.price), liquidityUsd: positive(o.liquidity), volumeUsd: num(o.volume) } : null;
}

/** One token, from the same sources in the same order as the lists, so a page and the board agree. */
export const readMarket = async (address: Address): Promise<Market | null> => (await readListed([address])).get(address) ?? null;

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

/** Tokens on X Layer whose ticker or name matches, deepest liquidity first so copycats sink. Null when the source did not answer. */
export async function searchTokens(q: string): Promise<TokenHit[] | null> {
  const d = await getJson(`${GECKO}/search/pools?${new URLSearchParams({ query: q, network: NETWORK, include: "base_token,quote_token" })}`, 60);
  if (!d) return null;
  const needle = q.toLowerCase();
  return tokensOfPools(d)
    .filter((t) => t.symbol.toLowerCase().includes(needle) || t.name.toLowerCase().includes(needle))
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    .slice(0, 8);
}

/** How many other coins trading on X Layer use exactly this ticker. Null when the source did not answer. */
export async function sameTicker(symbol: string, address: Address): Promise<number | null> {
  const hits = await searchTokens(symbol);
  return hits && hits.filter((t) => t.address !== address && t.symbol.toLowerCase() === symbol.toLowerCase()).length;
}

/** The pools with the most volume over 24 hours, the largest first. */
const volumePages = () => Promise.all([1, 2].map((p) => getJson(`${GECKO}/networks/${NETWORK}/pools?sort=h24_volume_usd_desc&include=base_token,quote_token&page=${p}`, 300)));

/** Dollars, wrapped majors and tokenised stocks: nobody asks whether their dev can dump. */
export const isMajor = (symbol: string) => /USD|^(W?OKB|DAI|x?(BTC|ETH|SOL)|W(BTC|ETH)|w[A-Z]{1,5}x|v4[A-Z]{1,5})$/.test(symbol.replace("\u20ae", "T").replace(/^x(?=USD)/, ""));

/** The coins with the most volume over 24 hours, added up over the pools listed. */
export function busiestOf(pages: (Record<string, unknown> | null)[], n: number): { address: Address; symbol: string; volumeUsd: number }[] {
  const volume = new Map<Address, { symbol: string; usd: number }>();
  const seen = new Set<string>();
  for (const d of pages) {
    const symbols = new Map(tokensOfPools(d).map((t) => [t.address, t.symbol]));
    for (const p of items(d?.data)) {
      if (seen.has(p.id)) continue; // a pool that moved between the two reads is on both pages
      seen.add(p.id);
      for (const side of ["base_token", "quote_token"]) {
        const raw = idAddress((p.relationships?.[side]?.data as { id: string } | undefined)?.id ?? "");
        const address = isAddress(raw, { strict: false }) ? getAddress(raw) : null;
        const symbol = address && symbols.get(address);
        if (!address || !symbol || isMajor(symbol)) continue;
        volume.set(address, { symbol, usd: (volume.get(address)?.usd ?? 0) + (num(at(p.attributes.volume_usd, "h24")) ?? 0) });
      }
    }
  }
  return [...volume].sort((a, b) => b[1].usd - a[1].usd).slice(0, n).map(([address, { symbol, usd }]) => ({ address, symbol, volumeUsd: usd }));
}

let lastBusiest: { at: number; coins: ReturnType<typeof busiestOf> } | undefined;
const BUSIEST_KEPT_MS = 3_600_000;

/**
 * Needs both pages: half a list would call the wrong coins the busiest. The source limits how often it is asked, so its last
 * full answer stands in for up to an hour. Empty after that.
 */
export async function busiestCoins(n: number) {
  const pages = await volumePages();
  if (pages.every(Boolean)) lastBusiest = { at: Date.now(), coins: busiestOf(pages, n) };
  return lastBusiest && Date.now() - lastBusiest.at < BUSIEST_KEPT_MS ? lastBusiest.coins : [];
}

/** The most traded tokens on X Layer, from two pages by volume and the trending one: what the wizard looks for in a connected wallet. */
export async function activeTokens(): Promise<TokenHit[]> {
  const pages = await Promise.all([
    volumePages(),
    getJson(`${GECKO}/networks/${NETWORK}/trending_pools?include=base_token,quote_token`, 120),
  ]);
  const hits = new Map<Address, TokenHit>();
  for (const t of pages.flat().flatMap(tokensOfPools)) if (!hits.has(t.address)) hits.set(t.address, t);
  return [...hits.values()];
}
