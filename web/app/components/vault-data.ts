import { erc20Abi, parseAbi, type Address, type Hex } from "viem";
import { client, type TokenScan } from "@/lib/scan";
import { vaultAbi } from "@/lib/vault/abi";
import { CHAIN_ID, NFT_MANAGERS, VaultConfigError, vaultAddress } from "@/lib/vault/config";
import { findLockEvent, findLockTx, readAllLocks, readTokenLocks, type LockInfo } from "@/lib/vault/read";
import { readPinkSnapshot, schedule, type PinkSchedule } from "@/lib/pinklock";
import { shortAddress } from "./address";
import { fmtAmount } from "./format";
import { judge, MIN_PERCENT, percentOf, skipReason, toStatus, type Judgement, type LockLike } from "./proof";
import type { LockStatus } from "./lock-status";

export type Locker = "Q-Lock" | "PinkLock";
/** What opens a lock, in words a trader can weigh. */
export const OPENS_WITH: Record<Locker, string> = { "Q-Lock": "post-quantum key", PinkLock: "owner's wallet key" };
export const OPENS_SENTENCE: Record<Locker, string> = { "Q-Lock": "Opens only with the post-quantum key", PinkLock: "Opens with the owner's wallet key" };

export type LockView = LockLike & {
  key: string;
  locker: Locker;
  /** why it is left out of the totals, null when it counts */
  skip: string | null;
  tx: Hex | null;
  pq?: { id: bigint; hash: Hex; dual: boolean; at: bigint; ours: boolean };
  pink?: { id: bigint; owner: Address; schedule: PinkSchedule };
};

type Source = { ok: true; block: bigint; locks: LockView[] } | { ok: false; reason: string; quiet: boolean };

const SHOWN = 12;
const unreadable = (what: string, e: unknown): Source => {
  console.error(what, e);
  return { ok: false, reason: `${what} did not answer.`, quiet: false };
};

/** The vault's deployer. Locks it made are ours, and the pages say so. */
const vaultAdmin = (vault: Address) => client.readContract({ address: vault, abi: vaultAbi, functionName: "ADMIN" });

/** Where to read the vault's verified source, or null unless Sourcify confirms a match. Next keeps the answer for 10 minutes. */
export async function verifiedSource(vault: Address): Promise<string | null> {
  try {
    const r = await fetch(`https://sourcify.dev/server/v2/contract/${CHAIN_ID}/${vault}`, { signal: AbortSignal.timeout(4000), next: { revalidate: 600 } });
    return r.ok && ((await r.json()) as { match?: string | null }).match ? `https://repo.sourcify.dev/${CHAIN_ID}/${vault}` : null;
  } catch {
    return null;
  }
}

async function qlockSource(token: Address, now: bigint): Promise<Source> {
  let vault: Address;
  try {
    vault = vaultAddress();
  } catch (e) {
    if (e instanceof VaultConfigError) return { ok: false, reason: e.message, quiet: true };
    throw e;
  }
  try {
    const admin = await vaultAdmin(vault);
    const locks = [];
    let offset = 0n;
    let block = 0n;
    for (let page = 0; page < 10; page++) {
      const p = await readTokenLocks(client, token, { offset, limit: 100n, vault });
      locks.push(...p.locks);
      block = p.block;
      if (p.nextOffset === null) break;
      offset = p.nextOffset;
    }
    const views: LockView[] = locks
      .filter((l) => !l.isNFT)
      .map((l) => ({
        key: `q${l.id}`,
        locker: "Q-Lock" as const,
        amount: l.amount,
        unlockTime: l.unlockTime,
        permanent: l.permanent,
        released: l.released,
        counted: l.counted,
        skip: skipReason({ amount: l.amount, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, counted: l.counted }, now),
        tx: null,
        pq: { id: l.id, hash: l.mlDsaPkHash, dual: l.dual, at: l.lockedAtBlock, ours: l.creator === admin },
      }))
      .sort((a, b) => Number(a.skip !== null) - Number(b.skip !== null) || Number(b.pq!.id - a.pq!.id));
    const shown = views.slice(0, SHOWN);
    const txs = await Promise.allSettled(shown.map((v) => findLockTx(client, { id: v.pq!.id, lockedAtBlock: v.pq!.at }, vault)));
    shown.forEach((v, i) => (v.tx = txs[i].status === "fulfilled" ? txs[i].value : null));
    return { ok: true, block, locks: shown };
  } catch (e) {
    return unreadable("The Q-Lock vault", e);
  }
}

async function pinkSource(token: Address, now: bigint): Promise<Source> {
  try {
    const snap = await readPinkSnapshot();
    const locks: LockView[] = snap.records
      .filter((r) => r.token === token)
      .map((r) => {
        const left = r.amount - r.unlockedAmount;
        const like: LockLike = { amount: left, unlockTime: r.tgeDate, permanent: false, released: left <= 0n, counted: true };
        return { ...like, key: `p${r.id}`, locker: "PinkLock" as const, skip: skipReason(like, now), tx: null, pink: { id: r.id, owner: r.owner, schedule: schedule(r) } };
      })
      .sort((a, b) => Number(a.skip !== null) - Number(b.skip !== null) || Number(b.pink!.id - a.pink!.id));
    return { ok: true, block: snap.block, locks: locks.slice(0, SHOWN) };
  } catch (e) {
    return unreadable("PinkLock", e);
  }
}

export type Proof = {
  status: LockStatus;
  judgement: Judgement | null;
  locks: LockView[];
  /** blocks the lock records were read at */
  blocks: { qlock?: bigint; pink?: bigint };
  notes: string[];
};

/** Everything the proof page shows about locks for one token, from the Q-Lock vault and PinkLock, read live. */
export async function readProof(scan: TokenScan, now: bigint): Promise<Proof> {
  const [q, p] = await Promise.all([qlockSource(scan.address, now), pinkSource(scan.address, now)]);
  const ok = [q, p].filter((s) => s.ok);
  if (!ok.length) return { status: { state: "unavailable", reason: "Lock records cannot be read right now." }, judgement: null, locks: [], blocks: {}, notes: [] };
  const locks = [q, p].flatMap((s) => (s.ok ? s.locks : []));
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const judgement = judge(locks, supply, now);
  const notes = [q, p].flatMap((s) => (!s.ok && !s.quiet ? [s.reason] : []));
  return { status: toStatus(judgement), judgement, locks, blocks: { qlock: q.ok ? q.block : undefined, pink: p.ok ? p.block : undefined }, notes };
}

const meta = parseAbi(["function token0() view returns (address)"]);

export type BoardRow = {
  key: string;
  token: Address;
  name: string | null;
  symbol: string | null;
  locker: Locker;
  percent: number;
  /** earliest opening, null when every counted lock is permanent */
  nearest: bigint | null;
  locks: number;
  /** some of it opens in steps rather than on one date */
  vesting: boolean;
};
export type PositionRow = { key: string; kind: string; tokenId: bigint; unlockTime: bigint; permanent: boolean; tx: Hex | null };
/** One lock in our own vault, released ones included. */
export type VaultRow = { id: bigint; token: Address; what: string; unlockTime: bigint; permanent: boolean; released: boolean; ours: boolean; isNFT: boolean; tx: Hex };
export type Board = {
  /** null until the vault address is set, or when the vault did not answer */
  vault: { address: Address; total: bigint; block: bigint; rows: VaultRow[] } | null;
  rows: BoardRow[];
  positions: PositionRow[];
  /** false when a locker could not be read, so a missing row is not read as "no locks" */
  complete: boolean;
};

const POSITION_KIND = new Map<string, string>([
  [NFT_MANAGERS.uniswapV3, "Uniswap V3 liquidity position"],
  [NFT_MANAGERS.uniswapV4, "Uniswap V4 liquidity position"],
]);

type Candidate = { token: Address; locker: Locker; locks: LockLike[]; vesting: boolean };

/** The newest locks in the vault. A lock whose transaction cannot be found is left out rather than shown without proof. */
async function vaultRows(vault: Address, locks: LockInfo[]): Promise<VaultRow[]> {
  const newest = locks.slice(-5).reverse();
  const [admin, events, meta] = await Promise.all([
    vaultAdmin(vault),
    Promise.allSettled(newest.map((l) => findLockEvent(client, l, vault))),
    client.multicall({
      allowFailure: true,
      contracts: newest.flatMap((l) => [
        { address: l.token, abi: erc20Abi, functionName: "symbol" } as const,
        { address: l.token, abi: erc20Abi, functionName: "decimals" } as const,
      ]),
    }),
  ]);
  return newest.flatMap((l, i): VaultRow[] => {
    const e = events[i];
    if (e.status === "rejected") {
      console.error("lock transaction", l.id, e.reason);
      return [];
    }
    const [symbol, decimals] = [meta[i * 2], meta[i * 2 + 1]];
    const what = l.isNFT
      ? `${POSITION_KIND.get(l.token) ?? "Position"} #${l.tokenId}`
      : `${decimals.status === "success" ? fmtAmount(e.value.amount, decimals.result as number) : e.value.amount} ${symbol.status === "success" ? symbol.result : shortAddress(l.token)}`;
    return [{ id: l.id, token: l.token, what, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, ours: l.creator === admin, isNFT: l.isNFT, tx: e.value.tx }];
  });
}

async function buildBoard(): Promise<Board> {
  let complete = true;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const byToken = new Map<string, Candidate>();
  const add = (token: Address, locker: Locker, like: LockLike, vesting = false) => {
    const k = `${locker}:${token}`;
    const c = byToken.get(k) ?? { token, locker, locks: [], vesting: false };
    c.locks.push(like);
    c.vesting ||= vesting;
    byToken.set(k, c);
  };

  const positions: PositionRow[] = [];
  let vault: Address | null = null;
  try {
    vault = vaultAddress();
  } catch (e) {
    if (!(e instanceof VaultConfigError)) throw e;
  }
  const [q, snap] = await Promise.allSettled([vault ? readAllLocks(client, { vault }) : Promise.resolve(null), readPinkSnapshot()]);
  if (q.status === "rejected") {
    console.error("Q-Lock vault", q.reason);
    complete = false;
  }
  if (snap.status === "rejected") {
    console.error("PinkLock", snap.reason);
    complete = false;
  }

  const nfts = [];
  if (q.status === "fulfilled" && q.value) {
    for (const l of q.value.locks) {
      const like = { amount: l.isNFT ? 0n : l.amount, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, counted: l.counted };
      if (skipReason(like, now) !== null) continue;
      if (l.isNFT) nfts.push(l);
      else add(l.token, "Q-Lock", like);
    }
  }
  if (snap.status === "fulfilled") {
    for (const r of snap.value.records) {
      const left = r.amount - r.unlockedAmount;
      const like: LockLike = { amount: left, unlockTime: r.tgeDate, permanent: false, released: left <= 0n, counted: true };
      if (skipReason(like, now) === null) add(r.token, "PinkLock", like, r.cycle > 0n && r.cycleBps > 0n && r.tgeBps < 10_000n);
    }
  }

  const tokens = [...new Set([...byToken.values()].map((c) => c.token))];
  const info = await client.multicall({
    allowFailure: true,
    contracts: tokens.flatMap((address) => [
      { address, abi: erc20Abi, functionName: "totalSupply" },
      { address, abi: erc20Abi, functionName: "symbol" },
      { address, abi: erc20Abi, functionName: "name" },
      { address, abi: meta, functionName: "token0" },
    ]),
  });
  const at = new Map(tokens.map((t, i) => [t, info.slice(i * 4, i * 4 + 4)]));

  const rows: BoardRow[] = [];
  for (const c of byToken.values()) {
    const [supply, symbol, name, token0] = at.get(c.token)!;
    // A liquidity token's supply is the pool's, not the project's, so its share says nothing about the dev's coins.
    if (token0.status === "success" || supply.status !== "success") continue;
    const j = judge(c.locks, supply.result as bigint, now);
    if (percentOf(j.locked, supply.result as bigint) < MIN_PERCENT) continue;
    rows.push({
      key: `${c.locker}:${c.token}`,
      token: c.token,
      name: name.status === "success" ? (name.result as string) : null,
      symbol: symbol.status === "success" ? (symbol.result as string) : null,
      locker: c.locker,
      percent: j.percent,
      nearest: j.nearest,
      locks: j.counted,
      vesting: c.vesting,
    });
  }
  rows.sort((a, b) => b.percent - a.percent);

  const shownNfts = nfts.filter((l) => POSITION_KIND.has(l.token)).slice(-20).reverse();
  const txs = await Promise.allSettled(shownNfts.map((l) => findLockTx(client, l, vault!)));
  shownNfts.forEach((l, i) => positions.push({ key: `n${l.id}`, kind: POSITION_KIND.get(l.token)!, tokenId: l.isNFT ? l.tokenId : l.id, unlockTime: l.unlockTime, permanent: l.permanent, tx: txs[i].status === "fulfilled" ? txs[i].value : null }));

  let own: Board["vault"] = null;
  if (vault && q.status === "fulfilled" && q.value) {
    own = { address: vault, total: q.value.total, block: q.value.block, rows: await vaultRows(vault, q.value.locks) };
  }
  return { vault: own, rows: rows.slice(0, 50), positions, complete };
}

const TTL_MS = 60_000;
let board: { at: number; p: Promise<Board> } | undefined;
export function readBoard(): Promise<Board> {
  if (!board || Date.now() - board.at > TTL_MS) {
    const entry = { at: Date.now(), p: buildBoard() };
    entry.p.catch(() => board === entry && (board = undefined));
    board = entry;
  }
  return board.p;
}

/** The vault address, or null while NEXT_PUBLIC_VAULT_ADDRESS is not set. */
export function vaultOrNull(): Address | null {
  try {
    return vaultAddress();
  } catch (e) {
    if (e instanceof VaultConfigError) return null;
    throw e;
  }
}
