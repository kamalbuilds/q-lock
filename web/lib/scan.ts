import { createPublicClient, erc20Abi, erc20Abi_bytes32, formatUnits, getAddress, hexToString, http, isAddress, type Address } from "viem";
import { xLayer } from "viem/chains";
import { okxCall, okxConfigured } from "./okx.ts";

export type Field<T> = { value: T; source: string; note?: string } | { value: null; source: string; reason: string };

export type TokenScan = {
  chainId: 196;
  address: Address;
  /** block every RPC read in this scan is pinned to */
  block: number;
  scannedAt: string;
  okxConfigured: boolean;
  name: Field<string>;
  symbol: Field<string>;
  decimals: Field<number>;
  totalSupply: Field<{ raw: string; formatted: string }>;
  priceUsd: Field<number>;
  liquidityUsd: Field<number>;
  volume24hUsd: Field<number>;
  /** share of total supply held by the 10 largest holders, 0 to 100 */
  top10HolderPercent: Field<number>;
  contractAge: Field<{ createdBlock: number; createdAt: string; ageSeconds: number }>;
};

export type ScanErrorCode = "invalid_address" | "not_a_contract" | "not_erc20" | "rpc_unavailable";
export class ScanError extends Error {
  code: ScanErrorCode;
  constructor(code: ScanErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const client = createPublicClient({
  chain: xLayer,
  transport: http(process.env.XLAYER_RPC_URL || undefined, { batch: { batchSize: 8 }, timeout: 10_000 }),
});

const GT = "https://api.geckoterminal.com/api/v2/networks/x-layer";
const OKX_PRICE_INFO = "/api/v6/dex/market/price-info";
const OKX_ADVANCED_INFO = "/api/v6/dex/market/token/advanced-info";

const errMsg = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0] : String(e));
const once = <T>(f: () => Promise<T>) => {
  let p: Promise<T> | undefined;
  return () => (p ??= f());
};
// OKX and GeckoTerminal send "" or null for unknown: Number("") is 0, a silent wrong answer.
const num = (x: unknown): number | null => {
  if (x === null || x === undefined || (typeof x === "string" && x.trim() === "")) return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

type Src<T> = { source: string; get: () => Promise<T | null | undefined> };

/** First source that yields a value wins; a fallback records why earlier sources failed; no value means null with every reason. */
async function firstOf<T>(srcs: Src<T>[]): Promise<Field<T>> {
  const why: string[] = [];
  for (const s of srcs) {
    try {
      const value = await s.get();
      if (value !== null && value !== undefined) return why.length ? { value, source: s.source, note: why.join("; ") } : { value, source: s.source };
      why.push(`${s.source}: no value`);
    } catch (e) {
      why.push(`${s.source}: ${errMsg(e)}`);
    }
  }
  return { value: null, source: srcs.map((s) => s.source).join(" | "), reason: why.join("; ") };
}

async function gtGet<T>(path: string): Promise<T> {
  const res = await fetch(GT + path, { headers: { accept: "application/json;version=20230302" }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) throw new Error("token not indexed (no DEX pool known to geckoterminal)");
  if (res.status === 429) throw new Error("geckoterminal rate limit (429)");
  if (!res.ok) throw new Error(`geckoterminal http ${res.status}`);
  return (await res.json()) as T;
}

// Smallest block with code: k-ary search, each round is batched JSON-RPC requests (rpc.xlayer.tech rejects batches above ~10 calls). Needs archive state, which rpc.xlayer.tech serves.
const ages = new Map<Address, { block: bigint; timestamp: bigint }>();
const FANOUT = 16n;
async function creation(address: Address, head: bigint) {
  const hit = ages.get(address);
  if (hit) return hit;
  let lo = -1n; // no code here
  let hi = head; // code here
  while (hi - lo > 1n) {
    const step = (hi - lo) / (FANOUT + 1n) || 1n;
    const points: bigint[] = [];
    for (let b = lo + step; b < hi && points.length < Number(FANOUT); b += step) points.push(b);
    const has = await Promise.all(points.map(async (blockNumber) => !!(await client.getCode({ address, blockNumber }))));
    const i = has.indexOf(true);
    if (i === -1) lo = points[points.length - 1];
    else {
      hi = points[i];
      if (i > 0) lo = points[i - 1];
    }
  }
  const found = { block: hi, timestamp: (await client.getBlock({ blockNumber: hi })).timestamp };
  ages.set(address, found);
  return found;
}

async function ageField(address: Address, head: bigint): Promise<TokenScan["contractAge"]> {
  const source = "rpc:eth_getCode k-ary search + eth_getBlockByNumber";
  try {
    const { block, timestamp } = await creation(address, head);
    return {
      value: { createdBlock: Number(block), createdAt: new Date(Number(timestamp) * 1000).toISOString(), ageSeconds: Math.floor(Date.now() / 1000) - Number(timestamp) },
      source,
    };
  } catch (e) {
    return { value: null, source, reason: errMsg(e) };
  }
}

async function scan(address: Address): Promise<TokenScan> {
  const lower = address.toLowerCase();
  let head: bigint, code: string | undefined, calls;
  try {
    head = await client.getBlockNumber();
    [code, calls] = await Promise.all([
      client.getCode({ address, blockNumber: head }),
      client.multicall({
        blockNumber: head,
        allowFailure: true,
        contracts: [
          { address, abi: erc20Abi, functionName: "decimals" },
          { address, abi: erc20Abi, functionName: "totalSupply" },
          { address, abi: erc20Abi, functionName: "name" },
          { address, abi: erc20Abi, functionName: "symbol" },
          { address, abi: erc20Abi_bytes32, functionName: "name" },
          { address, abi: erc20Abi_bytes32, functionName: "symbol" },
        ],
      }),
    ]);
  } catch (e) {
    throw new ScanError("rpc_unavailable", errMsg(e));
  }
  if (!code) throw new ScanError("not_a_contract", `${address} has no code on X Layer at block ${head}`);
  const [decimals, totalSupply, name, symbol, name32, symbol32] = calls;
  if (decimals.status !== "success" || totalSupply.status !== "success")
    throw new ScanError("not_erc20", `${address} is a contract but decimals() or totalSupply() does not answer`);

  const text = (call: "name" | "symbol", s: typeof name, b: typeof name32): Field<string> => {
    const v = s.status === "success" ? s.result : b.status === "success" ? hexToString(b.result, { size: 32 }).replace(/\0/g, "") : null;
    const source = `rpc:multicall3 ${call}()${s.status === "success" ? "" : " as bytes32"}`;
    if (v === null) return { value: null, source, reason: "call reverted or returned no data" };
    return v === "" ? { value: null, source, reason: `${call}() returned an empty string` } : { value: v, source };
  };

  const dec = decimals.result as number;
  const supply = totalSupply.result as bigint;

  // OKX is the planned primary; GeckoTerminal answers when no key is set or OKX fails.
  const okx = okxConfigured();
  const okxPrice = once(() => okxCall("POST", OKX_PRICE_INFO, [{ chainIndex: "196", tokenContractAddress: lower }]));
  const okxAdv = once(() => okxCall("GET", OKX_ADVANCED_INFO, { chainIndex: "196", tokenContractAddress: lower }));
  type GtToken = { data: { attributes: { price_usd?: string | null; volume_usd?: { h24?: string | null } } } };
  type GtInfo = { data: { attributes: { holders?: { distribution_percentage?: { top_10?: string | null } } | null } } };
  type GtPools = { data: { attributes: { reserve_in_usd?: string | null } }[] };
  const gtToken = once(() => gtGet<GtToken>(`/tokens/${lower}`));
  const gtInfo = once(() => gtGet<GtInfo>(`/tokens/${lower}/info`));
  const gtPools = once(() => gtGet<GtPools>(`/tokens/${lower}/pools?page=1`));

  const okxSrc = (field: string, endpoint: string, read: () => Promise<Record<string, unknown>>, check: (n: number) => boolean = (n) => n >= 0): Src<number>[] =>
    okx
      ? [{ source: `okx:${endpoint}#${field}`, get: async () => {
          const n = num((await read())[field]);
          if (n !== null && !check(n)) throw new Error(`out-of-range value ${n}`);
          return n;
        } }]
      : [];

  const [priceUsd, liquidityUsd, volume24hUsd, top10HolderPercent, contractAge] = await Promise.all([
    firstOf<number>([
      ...okxSrc("price", OKX_PRICE_INFO, okxPrice),
      { source: "geckoterminal:/tokens/{ca}#price_usd", get: async () => num((await gtToken()).data.attributes.price_usd) },
    ]),
    firstOf<number>([
      ...okxSrc("liquidity", OKX_PRICE_INFO, okxPrice),
      {
        // sum of pool TVL over the 20 deepest pools; the tail beyond that is dust
        source: "geckoterminal:/tokens/{ca}/pools#sum(reserve_in_usd)",
        get: async () => {
          const priced = (await gtPools()).data.map((p) => num(p.attributes.reserve_in_usd)).filter((n): n is number => n !== null);
          return priced.length ? priced.reduce((a, b) => a + b, 0) : null;
        },
      },
    ]),
    firstOf<number>([
      ...okxSrc("volume24H", OKX_PRICE_INFO, okxPrice),
      { source: "geckoterminal:/tokens/{ca}#volume_usd.h24", get: async () => num((await gtToken()).data.attributes.volume_usd?.h24) },
    ]),
    firstOf<number>([
      ...okxSrc("top10HoldPercent", OKX_ADVANCED_INFO, okxAdv, (n) => n >= 0 && n <= 100),
      {
        source: "geckoterminal:/tokens/{ca}/info#holders.distribution_percentage.top_10",
        get: async () => {
          const n = num((await gtInfo()).data.attributes.holders?.distribution_percentage?.top_10);
          if (n !== null && (n < 0 || n > 100)) throw new Error(`out-of-range value ${n}`);
          return n;
        },
      },
    ]),
    ageField(address, head),
  ]);

  return {
    chainId: 196,
    address,
    block: Number(head),
    scannedAt: new Date().toISOString(),
    okxConfigured: okx,
    name: text("name", name, name32),
    symbol: text("symbol", symbol, symbol32),
    decimals: { value: dec, source: "rpc:multicall3 decimals()" },
    totalSupply: { value: { raw: supply.toString(), formatted: formatUnits(supply, dec) }, source: "rpc:multicall3 totalSupply()" },
    priceUsd,
    liquidityUsd,
    volume24hUsd,
    top10HolderPercent,
    contractAge,
  } as TokenScan;
}

// GeckoTerminal's free tier allows 30 calls per minute and one scan can use 3, so repeat scans inside 30 s reuse the result.
const recent = new Map<Address, { at: number; scan: Promise<TokenScan> }>();
const TTL_MS = 30_000;

export async function scanToken(input: string): Promise<TokenScan> {
  if (!isAddress(input)) throw new ScanError("invalid_address", "expected a 0x-prefixed 20-byte hex address (checksummed or all one case)");
  const address = getAddress(input);
  const now = Date.now();
  for (const [k, v] of recent) if (now - v.at > TTL_MS) recent.delete(k);
  let hit = recent.get(address);
  if (!hit) {
    hit = { at: now, scan: scan(address) };
    recent.set(address, hit);
    hit.scan.catch(() => recent.delete(address));
  }
  return hit.scan;
}
