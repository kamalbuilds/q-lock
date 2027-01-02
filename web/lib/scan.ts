import { createPublicClient, erc20Abi, erc20Abi_bytes32, formatUnits, getAddress, hexToString, http, isAddress, type Address } from "viem";
import { xLayer } from "viem/chains";
import { answered } from "./rpc.ts";

export type Field<T> = { value: T; source: string } | { value: null; source: string; reason: string };

/** What the proof page needs about a token, read from X Layer at one block. */
export type TokenScan = {
  chainId: 196;
  address: Address;
  /** block every read in this scan is pinned to */
  block: number;
  scannedAt: string;
  name: Field<string>;
  symbol: Field<string>;
  decimals: Field<number>;
  totalSupply: Field<{ raw: string; formatted: string }>;
};

export type ScanErrorCode = "invalid_address" | "not_a_contract" | "not_erc20" | "rpc_unavailable";
export class ScanError extends Error {
  code: ScanErrorCode;
  constructor(code: ScanErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export const client = createPublicClient({
  chain: xLayer,
  transport: http(process.env.XLAYER_RPC_URL || undefined, { batch: { batchSize: 8 }, timeout: 10_000 }),
});

const errMsg = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0] : String(e));

async function scan(address: Address): Promise<TokenScan> {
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
      }).then(answered),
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
  return {
    chainId: 196,
    address,
    block: Number(head),
    scannedAt: new Date().toISOString(),
    name: text("name", name, name32),
    symbol: text("symbol", symbol, symbol32),
    decimals: { value: dec, source: "rpc:multicall3 decimals()" },
    totalSupply: { value: { raw: supply.toString(), formatted: formatUnits(supply, dec) }, source: "rpc:multicall3 totalSupply()" },
  } as TokenScan;
}

// The page and its share image both read the token, so repeat reads inside 30 s reuse one result.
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
