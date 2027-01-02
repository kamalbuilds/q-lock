import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Worker as ThreadWorker } from "node:worker_threads";
import { createPublicClient, custom, encodeAbiParameters, getAddress, keccak256, pad, toHex, type Address, type Hex, type PublicClient } from "viem";
import { xLayer } from "viem/chains";

/** The repo root, or another checkout whose vault the tests should run against. */
const build = process.env.QLOCK_ROOT ? pathToFileURL(`${process.env.QLOCK_ROOT}/`) : new URL("../../../", import.meta.url);
const artifact = (p: string) => JSON.parse(readFileSync(new URL(p, build), "utf8"));

export const VAULT_ART = artifact("out/PQLockVault.sol/PQLockVault.json");
export const TOKEN_CODE: Hex = artifact("out/PQLockVault.t.sol/Token.json").deployedBytecode.object;
export const NFT_CODE: Hex = artifact("out/PQLockVault.t.sol/ReissuedNFT.json").deployedBytecode.object;
const RPC = process.env.XLAYER_RPC_URL || "https://rpc.xlayer.tech";

/** Fixed addresses with no code on X Layer, filled in per call through eth_call state overrides. */
export const VAULT = getAddress("0x00000000000000000000000000000000000fa001");
export const TOKEN = getAddress("0x00000000000000000000000000000000000fa002");
export const NFT = getAddress("0x00000000000000000000000000000000000fa003");
export const ALICE = getAddress("0x00000000000000000000000000000000000a11ce");
export const BOB = getAddress("0x0000000000000000000000000000000000000b0b");

export type Override = { code?: Hex; balance?: Hex; stateDiff?: Record<Hex, Hex> };

/** The compiled vault in out/ must be the one built from src/, or every digest comparison below proves nothing. */
export function assertArtifactFresh() {
  const src = readFileSync(new URL("src/PQLockVault.sol", build), "utf8");
  const want = VAULT_ART.metadata.sources["src/PQLockVault.sol"].keccak256;
  if (keccak256(toHex(src)) !== want) throw new Error("out/PQLockVault.sol is stale: run forge build");
}

let id = 0;
async function rpc(method: string, params: unknown[]) {
  let j: { result?: unknown; error?: { code: number; message: string; data?: Hex } } = {};
  // refused for asking too often: that reply has neither a result nor an error, which would pass for a call that returned nothing
  for (let i = 0; ; i++) {
    const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
    j = (await res.json().catch(() => ({}))) as typeof j;
    if (res.ok && ("result" in j || (j.error && !/rate limit/i.test(j.error.message)))) break;
    if (i === 5) throw new Error(`${method}: HTTP ${res.status}, no answer`);
    await new Promise((done) => setTimeout(done, 500 * 2 ** i));
  }
  if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
  return j.result;
}

/** X Layer client whose every eth_call runs with these overrides. Reads of anything else are the real chain. */
export function clientWith(overrides: Record<Address, Override>): PublicClient {
  const wire = Object.fromEntries(Object.entries(overrides).map(([a, o]) => [a, { ...(o.code && { code: o.code }), ...(o.balance && { balance: o.balance }), ...(o.stateDiff && { stateDiff: o.stateDiff }) }]));
  return createPublicClient({
    chain: xLayer,
    transport: custom({
      request: async ({ method, params }: { method: string; params?: unknown }) => {
        const p = (params ?? []) as unknown[];
        return rpc(method, method === "eth_call" ? [p[0], p[1] ?? "latest", wire] : p);
      },
    }),
  }) as PublicClient;
}

export const rawRpc = rpc;

// Storage of the compiled contracts, found by reading it back through getLock, ownerOf and balanceOf.
const word = (n: bigint | number | boolean) => pad(toHex(BigInt(n)), { size: 32 });
const addrWord = (a: Address) => pad(a, { size: 32 });
const mapping = (key: Hex, base: Hex): Hex => keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [pad(key, { size: 32 }), base]));
const plus = (slot: Hex, n: number): Hex => word(BigInt(slot) + BigInt(n));

export type SeedLock = { token: Address; unlockTime: bigint; released?: boolean; isNFT?: boolean; creator: Address; lockedAtBlock?: bigint; amount: bigint; mlDsaPkHash?: Hex; slhDsaPk?: Hex };

/** Vault storage as lock() would leave it, slots from forge inspect: _owner 0, _pendingOwner 1, lockFee 2, feeRecipient 3, identitySBT 4, owed 5, _locks 6, _locksByToken 7, _nftLock 8. */
export function seedVault(locks: SeedLock[], fee = 0n): Override {
  const d: Record<Hex, Hex> = { [word(6)]: word(locks.length), [word(2)]: word(fee), [word(3)]: addrWord(ALICE) };
  const base = BigInt(keccak256(word(6)));
  const perToken = new Map<Address, number[]>();
  locks.forEach((l, i) => {
    const s = word(base + BigInt(5 * i));
    const packed = BigInt(l.token) | (l.unlockTime << 160n) | (BigInt(!!l.released) << 224n) | (BigInt(!!l.isNFT) << 232n);
    d[s] = word(packed);
    d[plus(s, 1)] = word(BigInt(l.creator) | ((l.lockedAtBlock ?? 0n) << 160n));
    d[plus(s, 2)] = word(l.amount);
    d[plus(s, 3)] = l.mlDsaPkHash ?? word(0);
    d[plus(s, 4)] = l.slhDsaPk ?? word(0);
    perToken.set(l.token, [...(perToken.get(l.token) ?? []), i]);
    if (l.isNFT) d[mapping(word(l.amount), mapping(addrWord(l.token), word(8)))] = word(i);
  });
  for (const [token, ids] of perToken) {
    const arr = mapping(addrWord(token), word(7));
    d[arr] = word(ids.length);
    ids.forEach((lockId, i) => (d[plus(keccak256(arr), i)] = word(lockId)));
  }
  const owed = new Map<Address, bigint>();
  for (const l of locks) if (!l.isNFT && !l.released) owed.set(l.token, (owed.get(l.token) ?? 0n) + l.amount);
  for (const [token, sum] of owed) d[mapping(addrWord(token), word(5))] = word(sum);
  return { code: VAULT_ART.deployedBytecode.object, stateDiff: d };
}

/** OpenZeppelin ERC20 storage: _balances (0), _allowances (1). */
export const erc20State = (balances: [Address, bigint][], allowances: [Address, Address, bigint][] = []): Override => ({
  code: TOKEN_CODE,
  stateDiff: Object.fromEntries([
    ...balances.map(([a, v]) => [mapping(addrWord(a), word(0)), word(v)]),
    ...allowances.map(([owner, spender, v]) => [mapping(addrWord(spender), mapping(addrWord(owner), word(1))), word(v)]),
  ]) as Record<Hex, Hex>,
});

/** OpenZeppelin ERC721 storage: _owners (2), _balances (3), _tokenApprovals (4). */
export const nftState = (owners: [bigint, Address][], approvals: [bigint, Address][] = []): Override => ({
  code: NFT_CODE,
  stateDiff: Object.fromEntries([
    ...approvals.map(([id, to]) => [mapping(word(id), word(4)), addrWord(to)]),
    ...owners.map(([id, o]) => [mapping(word(id), word(2)), addrWord(o)]),
    ...[...new Set(owners.map(([, o]) => o))].map((o) => [mapping(addrWord(o), word(3)), word(owners.filter(([, x]) => x === o).length)]),
  ]) as Record<Hex, Hex>,
});

export const revertName = (e: unknown): string | undefined => (e as { walk?: (f: (x: unknown) => boolean) => { data?: { errorName?: string } } }).walk?.((x) => !!(x as { data?: { errorName?: string } }).data?.errorName)?.data?.errorName;

/** Web Worker stand-in for node: runs the real slh.worker.ts in a worker thread behind the browser's Worker interface. */
export function installWorkerShim() {
  class W {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: { message: string }) => void) | null = null;
    t: ThreadWorker;
    constructor(url: URL) {
      const boot = `const { parentPort } = require("node:worker_threads");
        globalThis.self = globalThis;
        globalThis.postMessage = (m) => parentPort.postMessage(m);
        import(${JSON.stringify(url.href)}).then(() => parentPort.on("message", (d) => globalThis.onmessage({ data: d })));`;
      this.t = new ThreadWorker(boot, { eval: true });
      this.t.on("message", (data) => this.onmessage?.({ data }));
      this.t.on("error", (e) => this.onerror?.({ message: e.message }));
    }
    postMessage(m: unknown) { this.t.postMessage(m); }
    terminate() { void this.t.terminate(); }
  }
  (globalThis as unknown as { Worker: unknown }).Worker = W;
  return () => { delete (globalThis as unknown as { Worker?: unknown }).Worker; };
}
