import { cacheLife, unstable_cache } from "next/cache";
import { erc20Abi, formatUnits, parseAbi, type Address, type Hex } from "viem";
import { findLaunch } from "@/lib/launch";
import { client, type TokenScan } from "@/lib/scan";
import { vaultAbi } from "@/lib/vault/abi";
import { CHAIN_ID, positionKind, VaultConfigError, vaultAddress } from "@/lib/vault/config";
import { signedLock, type SignedLock } from "@/lib/vault/onchain";
import { findLockEvent, findLockTx, readAllLocks, readBacking, readTokenLocks, stillThere, type AllLocks, type LockInfo } from "@/lib/vault/read";
import { busiestCoins, readListed, type Market } from "@/lib/market";
import { readPinkSnapshot, readPinkToken, RETRY_MS, schedule, type PinkSchedule } from "@/lib/pinklock";
import { deepest, pairsAmong, type Pair } from "@/lib/pools";
import { isLiquidity, readPositions } from "@/lib/vault/position";
import { heldBy } from "@/lib/balances";
import { answered, askEach, unanswered } from "@/lib/rpc";
import { shortAddress } from "./address";
import { fmtAmount, fmtHolds } from "./format";
import { judge, MIN_PERCENT, ownLock, percentOf, pinkLike, skipReason, soonOf, tally, toStatus, walletsBehind, type Held, type Judgement, type LockLike, type LockStatus, type Maker, type Soon } from "./proof";

export type Locker = "Q-Lock" | "PinkLock";

export type LockView = LockLike & {
  key: string;
  locker: Locker;
  /** why it is left out of the totals, null when it counts */
  skip: string | null;
  tx: Hex | null;
  /** unix seconds the lock was made, null when its block could not be read */
  madeAt: bigint | null;
  pq?: { id: bigint; hash: Hex; creator: Address; at: bigint; ours: boolean; /** null until its transaction is read, or when the lock came through another contract */ signed: SignedLock | null };
  pink?: { id: bigint; owner: Address; schedule: PinkSchedule };
};

type Source = { ok: true; block: bigint; locks: LockView[]; /** our vault only: what it has of the token against what it owes */ backing?: { owed: bigint; held: bigint } } | { ok: false; reason: string; quiet: boolean };

/** locks listed per source: the totals always cover all of them */
const SHOWN = 12;
const unreadable = (what: string, e: unknown): Source => {
  console.error(what, e);
  return { ok: false, reason: `${what} did not answer.`, quiet: false };
};

/** The vault's deployer. Locks it made are ours, and the pages say so. */
const vaultAdmin = (vault: Address) => client.readContract({ address: vault, abi: vaultAbi, functionName: "owner" });

/** The key and signature in the transaction that made a lock. Null when they cannot be read: the fingerprint still identifies the key. */
const readSigned = (hash: Hex, lock: { mlDsaPkHash: Hex; creator: Address }, vault: Address) =>
  client.getTransaction({ hash }).then(
    (t) => signedLock(t.input, lock, vault),
    (e) => (console.error("lock transaction", hash, e), null),
  );

/** The public key that opens a lock, from the transaction that made it. */
export const readLockKey = async (lock: LockInfo, vault: Address): Promise<Hex | null> => {
  const tx = await findLockTx(client, lock, vault).catch(() => null);
  return tx && ((await readSigned(tx, lock, vault))?.publicKey ?? null);
};

/** Where to read the vault's verified source, or null unless Sourcify confirms a match. Next keeps the answer for 10 minutes. */
export async function verifiedSource(vault: Address): Promise<string | null> {
  try {
    const r = await fetch(`https://sourcify.dev/server/v2/contract/${CHAIN_ID}/${vault}`, { signal: AbortSignal.timeout(4000), next: { revalidate: 600 } });
    return r.ok && ((await r.json()) as { match?: string | null }).match ? `https://repo.sourcify.dev/${CHAIN_ID}/${vault}` : null;
  } catch {
    return null;
  }
}

async function qlockSource(token: Address, now: bigint, at: bigint): Promise<Source> {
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
    for (;;) {
      const p = await readTokenLocks(client, token, { offset, limit: 1000n, vault, block: at });
      locks.push(...p.locks);
      if (p.nextOffset === null) break;
      offset = p.nextOffset;
    }
    const backing = await readBacking(client, [token], vault, at);
    const views: LockView[] = stillThere(locks, backing)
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
        madeAt: null,
        pq: { id: l.id, hash: l.mlDsaPkHash, creator: l.creator, at: l.lockedAtBlock, ours: l.creator === admin, signed: null },
      }))
      .sort((a, b) => Number(a.skip !== null) - Number(b.skip !== null) || Number(b.pq!.id - a.pq!.id));
    const shown = views.slice(0, SHOWN);
    const txs = await Promise.allSettled(shown.map((v) => findLockTx(client, { id: v.pq!.id, lockedAtBlock: v.pq!.at }, vault)));
    const made = await Promise.allSettled(shown.map((v) => client.getBlock({ blockNumber: v.pq!.at })));
    shown.forEach((v, i) => {
      const [tx, at] = [txs[i], made[i]];
      v.tx = tx.status === "fulfilled" ? tx.value : null;
      v.madeAt = at.status === "fulfilled" ? at.value.timestamp : null;
    });
    // the page draws one key, the one of the first lock listed
    if (shown[0]?.tx) shown[0].pq!.signed = await readSigned(shown[0].tx, { mlDsaPkHash: shown[0].pq!.hash, creator: shown[0].pq!.creator }, vault);
    return { ok: true, block: at, locks: views, backing: backing.get(token) };
  } catch (e) {
    return unreadable("The Q-Lock vault", e);
  }
}

async function pinkSource(token: Address, now: bigint, at: bigint): Promise<Source> {
  try {
    const snap = await readPinkToken(token, client, at);
    const locks: LockView[] = snap.records
      .map((r) => {
        const like = pinkLike(r, now);
        return { ...like, key: `p${r.id}`, locker: "PinkLock" as const, skip: skipReason(like, now), tx: null, madeAt: r.lockDate, pink: { id: r.id, owner: r.owner, schedule: schedule(r) } };
      })
      .sort((a, b) => Number(a.skip !== null) - Number(b.skip !== null) || Number(b.pink!.id - a.pink!.id));
    return { ok: true, block: snap.block, locks };
  } catch (e) {
    return unreadable("PinkLock", e);
  }
}

export type Proof = {
  status: LockStatus;
  judgement: Judgement | null;
  /** share of supply in counted Q-Lock locks: the part a wallet key cannot open */
  quantumPercent: number;
  /** earliest opening of each kind of lock, null when that part never opens */
  opens: { quantum: bigint | null; wallet: bigint | null };
  /** whether only a first part of each opens then */
  parts: { quantum: boolean; wallet: boolean };
  /** at most SHOWN from each source */
  locks: LockView[];
  /** every wallet that locked this coin, listed or not, by whether a lock of its counts */
  lockers: { counted: Maker[]; left: Address[] };
  /** who made the counted Q-Locks, with the amount of each lock */
  makers: Maker[];
  /** locked pools that hold this coin, the one with most of it first. Null when they could not be read. */
  pools: PoolLock[] | null;
  /** what the wallets behind the counted locks hold outside them, in percent of supply. Null when it was not read. */
  held: Held | null;
  /** percent of what the vault owes its lockers that it really has, null when that is all of it */
  backed: number | null;
  /** locks left out of the totals, listed or not */
  skipped: number;
  /** blocks the lock records were read at */
  blocks: { qlock?: bigint; pink?: bigint };
  notes: string[];
};

/** Everything the proof page shows about locks for one token, from the Q-Lock vault and PinkLock, all at the block the page prints. */
export async function readProof(scan: TokenScan, now: bigint): Promise<Proof> {
  const at = BigInt(scan.block);
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const [q, p, pools] = await Promise.all([qlockSource(scan.address, now, at), pinkSource(scan.address, now, at), readPools(scan.address, supply, now, at)]);
  const ok = [q, p].filter((s) => s.ok);
  if (!ok.length) return { status: { state: "unavailable", reason: "Lock records cannot be read right now." }, judgement: null, quantumPercent: 0, opens: { quantum: null, wallet: null }, parts: { quantum: false, wallet: false }, locks: [], lockers: { counted: [], left: [] }, makers: [], pools, held: null, backed: null, skipped: 0, blocks: {}, notes: [] };
  const { soon, ...t } = tally(ok.map((s) => s.locks), supply, now, SHOWN);
  const notes = [q, p].flatMap((s) => (!s.ok && !s.quiet ? [s.reason] : []));
  const all = ok.flatMap((s) => s.locks.map((l) => ({ ...l, by: l.pq?.creator ?? l.pink!.owner })));
  const wallets = walletsBehind(all, now);
  const held = await heldBy(client, wallets.map((wallet) => ({ token: scan.address, wallet, supply })), at);
  const b = q.ok ? q.backing : undefined;
  const backed = b && b.held < b.owed ? percentOf(b.held, b.owed) : null;
  const counted = all.filter((l) => l.skip === null);
  const lockers = { counted, left: [...new Set(all.map((l) => l.by))].filter((w) => !wallets.includes(w)) };
  return { ...t, lockers, makers: counted.filter((l) => l.pq), pools, backed, held: sumHeld(held), status: toStatus(t.judgement, notes.join(" "), soon), blocks: { qlock: q.ok ? q.block : undefined, pink: p.ok ? p.block : undefined }, notes };
}

const sumHeld = (shares: (number | null)[]): Held | null => (shares.length && shares[0] !== null ? { percent: shares.reduce<number>((a, b) => a + (b ?? 0), 0), wallets: shares.length } : null);

/** One locked pool, as its coin's page says it. */
export type PoolLock = {
  pool: Address;
  /** the coin asked about comes first */
  pair: [Side, Side];
  /** share of the pool token that is locked */
  percent: number;
  /** earliest opening, null when it never opens */
  nearest: bigint | null;
  /** parts of it open on different days */
  several: boolean;
  /** which lockers hold it */
  on: string;
  /** the exchange that vouches for it */
  exchange: string;
  /** what the whole pool holds, null when it was not read */
  holds: string | null;
  /** share of the coin's supply inside the pool */
  share: number;
};
const POOLS_SHOWN = 5;

/**
 * The locked pools a coin is in. Which pools there are comes from the board's records, at most ten minutes old; what is locked and
 * held is read at the given block. A pool counts from 1% of it locked and 1% of supply inside, whatever the day it opens: the day stands beside it.
 */
async function poolsOf(pairs: Pair[], coin: Address, supply: bigint, now: bigint, at: bigint): Promise<PoolLock[]> {
  const mine = pairs.filter((p) => p.sides.includes(coin));
  if (!mine.length) return [];
  const inside = answered(await askEach(client, { blockNumber: at, contracts: mine.map(({ pool }) => ({ address: coin, abi: erc20Abi, functionName: "balanceOf", args: [pool] }) as const) }));
  const share = new Map(mine.map(({ pool }, i) => [pool, inside[i].status === "success" ? percentOf(inside[i].result as bigint, supply) : 0]));
  const vault = vaultOrNull();
  const ours = vault ? (await vaultLocks(vault)).locks : [];
  const read = await Promise.all(
    deepest(mine, share, POOLS_SHOWN).map(async ({ pool, sides, exchange }): Promise<PoolLock | null> => {
      const pair = [coin, sides.find((s) => s !== coin) ?? coin];
      const [pink, facts] = await Promise.all([
        readPinkToken(pool, client, at),
        askEach(client, {
          blockNumber: at,
          contracts: [
            { address: pool, abi: erc20Abi, functionName: "totalSupply" } as const,
            ...pair.flatMap((address) => [{ address, abi: erc20Abi, functionName: "symbol" } as const, { address, abi: erc20Abi, functionName: "decimals" } as const, { address, abi: erc20Abi, functionName: "balanceOf", args: [pool] } as const]),
          ],
        }).then(answered),
      ]);
      const locks = [
        ...pink.records.map((r) => ({ ...pinkLike(r, now), on: "PinkLock" })),
        ...ours.flatMap((l) => (!l.isNFT && l.token === pool ? [{ amount: l.amount, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, counted: l.counted, steps: false, on: "Q-Lock" }] : [])),
      ].filter((l) => !l.released && l.counted && (l.permanent || l.unlockTime > now));
      const total = facts[0].status === "success" ? (facts[0].result as bigint) : 0n;
      const percent = percentOf(locks.reduce((a, l) => a + l.amount, 0n), total);
      if (percent < MIN_PERCENT) return null;
      const days = [...new Set(locks.map((l) => (l.permanent ? null : l.unlockTime / 86_400n)))];
      const dates = locks.filter((l) => !l.permanent).map((l) => l.unlockTime);
      const side = (i: number) => {
        const [symbol, decimals, amount] = facts.slice(1 + i * 3, 4 + i * 3);
        return { address: pair[i], symbol: symbol.status === "success" ? String(symbol.result) : shortAddress(pair[i]), amount: amount.status === "success" && decimals.status === "success" ? (amount.result as bigint) : null, decimals: decimals.status === "success" ? Number(decimals.result) : 0 };
      };
      const both = [side(0), side(1)] as const;
      return { pool, pair: [{ address: both[0].address, symbol: both[0].symbol }, { address: both[1].address, symbol: both[1].symbol }], percent, nearest: dates.length ? dates.reduce((a, b) => (b < a ? b : a)) : null, several: days.length > 1 || locks.some((l) => l.steps), exchange, on: [...new Set(locks.map((l) => l.on))].join(" and "), holds: fmtHolds(both), share: share.get(pool)! };
    }),
  );
  return read.filter((p) => p !== null);
}

/** Null when they could not be read: then nobody may say there is none. */
async function readPools(coin: Address, supply: bigint, now: bigint, at: bigint): Promise<PoolLock[] | null> {
  try {
    const { pairs } = await readBoard();
    return pairs && (await poolsOf(pairs, coin, supply, now, at));
  } catch (e) {
    console.error("locked pools", coin, e instanceof Error ? e.message.split("\n")[0] : e);
    return null;
  }
}

/** The wallet that launched a coin and what it held at one block, both from the chain. */
export type Dev = { wallet: Address; tx: Hex; percent: number };

// a launch never changes, so it is kept for good; one that could not be read throws and is not kept
const launchOf = unstable_cache(
  async (token: Address) => {
    const l = await findLaunch(client, token);
    if (!l) throw new Error("no launch transaction found");
    return l;
  },
  ["launch-v1"],
  { revalidate: false },
);

/** Null when the launch or the balance could not be read: then nobody may say what the dev holds. */
export async function readDev(token: Address, supply: bigint, at: bigint): Promise<Dev | null> {
  try {
    const { wallet, tx } = await launchOf(token);
    const [percent] = await heldBy(client, [{ token, wallet, supply }], at);
    return percent === null ? null : { wallet, tx, percent };
  } catch (e) {
    console.error("launch", token, e instanceof Error ? e.message.split("\n")[0] : e);
    return null;
  }
}

/** Whether the wallet that launched the coin stands behind these Q-Locks, by the one rule page, board and cards share. Null when the launch could not be read before late. */
export async function byLaunch(token: Address, makers: Maker[], supply: bigint, late: Promise<null>): Promise<boolean | null> {
  const wallet = await Promise.race([launchOf(token).then((l) => l.wallet, () => null), late]);
  return wallet && ownLock(wallet, makers, supply);
}

const pairAbi = parseAbi(["function token0() view returns (address)"]);

export type BoardRow = {
  token: Address;
  name: string | null;
  symbol: string | null;
  /** share of supply in locks that count, 0 when none was found */
  percent: number;
  /** the part of percent that only a post-quantum key opens */
  quantum: number;
  /** when that part first opens, null when it never does */
  quantumNearest: bigint | null;
  lockers: Locker[];
  /** what the wallets behind these locks hold outside them, in percent of supply. Null when it was not read. */
  held: Held | null;
  /** earliest opening, null when every counted lock is permanent */
  nearest: bigint | null;
  /** whether the launch wallet made the Q-Locks here. Null when there are none or the launch was not read. */
  byLaunch: boolean | null;
  locks: number;
  /** only a first part of it opens on the nearest date */
  parts: boolean;
  quantumParts: boolean;
  /** dollars, null when nobody quotes a price */
  value: number | null;
  market: Market | null;
};
/** One of the busiest coins. dev is null when its launch could not be read. */
export type Busy = { token: Address; symbol: string; /** of supply, in locks that count */ percent: number; quantum: number; volumeUsd: number; dev: Dev | null; /** a pool of it is locked */ pooled: boolean };
export type Side = { address: Address; symbol: string };
export type PositionRow = { key: string; id: bigint; kind: string; tokenId: bigint; pair: [Side, Side]; /** amounts inside it now, null when one could not be read */ holds: string | null; /** the pool runs somebody's code on every trade and withdrawal */ hook: boolean; unlockTime: bigint; permanent: boolean; by: Address; tx: Hex | null };
/** One lock in our own vault, released ones included. */
export type VaultRow = { id: bigint; token: Address; symbol: string | null; what: string; unlockTime: bigint; permanent: boolean; released: boolean; ours: boolean; isNFT: boolean; by: Address; tx: Hex };
export type Board = {
  /** null until the vault address is set, or when the vault did not answer */
  vault: { address: Address; total: bigint; block: bigint; rows: VaultRow[]; /** the key behind the first post-quantum coin on the board: never just the newest lock, which anyone can make of any token */ key: { name: string; publicKey: Hex } | null } | null;
  /** every coin with a lock that counts */
  rows: BoardRow[];
  positions: PositionRow[];
  /** the coins with the most volume over 24 hours and whether a lock that counts was found. Empty when the source or a locker did not answer. */
  busiest: Busy[];
  /** lock records read on PinkLock and how many different tokens they are for */
  scanned: { records: number; tokens: number; /** records of the one token that has the most */ most: number } | null;
  /** unix seconds: ages and "soon" are measured from here, so a cached page agrees with itself */
  readAt: number;
  /** pool tokens with a running lock, and the coins in them. Null when that was not answered. */
  pairs: Pair[] | null;
  /** coins with a lock that would count but for its size */
  small: Address[];
  /** locks that open within days: size and date by coin */
  soon: { token: Address; soon: Soon }[];
  /** block the PinkLock records were read at */
  block: bigint | null;
  /** block the balances were read at, the newest one here */
  at: bigint | null;
  /** false when a locker could not be read, so a missing row is not read as "no locks" */
  complete: boolean;
};

/** The vault's locks at most 30 seconds old: the board, the proof page and its image all ask. Only finished reads are kept: a cached page must not wait on another request's promise. */
let all: { at: number; locks: AllLocks } | undefined;
async function vaultLocks(vault: Address): Promise<AllLocks> {
  if (!all || Date.now() - all.at > 30_000) all = { at: Date.now(), locks: await readAllLocks(client, { vault }) };
  return all.locks;
}

/** The newest locks in the vault. A lock whose transaction cannot be found is left out rather than shown without proof. */
async function vaultRows(vault: Address, locks: LockInfo[]): Promise<VaultRow[]> {
  const newest = locks.slice(-5).reverse();
  const [admin, events, meta] = await Promise.all([
    vaultAdmin(vault),
    Promise.allSettled(newest.map((l) => findLockEvent(client, l, vault))),
    askEach(client, {
      per: 2,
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
      ? `${positionKind(l.token) ? `${positionKind(l.token)} position` : "NFT"} #${l.tokenId}`
      : `${decimals.status === "success" ? fmtAmount(e.value.amount, decimals.result as number) : e.value.amount} ${symbol.status === "success" ? symbol.result : shortAddress(l.token)}`;
    return [{ id: l.id, token: l.token, symbol: !l.isNFT && symbol.status === "success" ? (symbol.result as string) : null, what, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, ours: l.creator === admin, isNFT: l.isNFT, by: l.creator, tx: e.value.tx }];
  });
}

/** The newest 20 locked Uniswap positions that still count, for one token or for all, with the two tokens of each pool. sure is false when one of them could not be read. */
async function positionRows(vault: Address, { locks, block }: AllLocks, now: bigint, token?: Address): Promise<{ rows: PositionRow[]; sure: boolean }> {
  const nfts = locks
    .flatMap((l) => (l.isNFT && positionKind(l.token) && skipReason({ amount: 0n, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, counted: l.counted }, now) === null ? [l] : []))
    .reverse();
  if (!nfts.length) return { rows: [], sure: true };
  // every position is looked at before the limit when a token is given, so other tokens' newer ones cannot push it out
  const asked = token ? nfts : nfts.slice(0, 20);
  const inside = await readPositions(client, asked.map((l) => ({ manager: l.token, tokenId: l.tokenId })), block);
  const held = asked.flatMap((lock, i) => {
    const p = inside[i];
    return isLiquidity(p, token) ? [{ lock, p }] : [];
  }).slice(0, 20);
  const txs = await Promise.allSettled(held.map((r) => findLockTx(client, r.lock, vault)));
  const rows = held.map(({ lock: l, p }, i) => {
    const tx = txs[i];
    return { key: `n${l.id}`, id: l.id, kind: positionKind(l.token)!, tokenId: l.tokenId, pair: p.pair, holds: fmtHolds(p.pair), hook: p.hook !== null, unlockTime: l.unlockTime, permanent: l.permanent, by: l.creator, tx: tx.status === "fulfilled" ? tx.value : null };
  });
  return { rows, sure: !inside.includes(null) };
}

/** Locked liquidity positions that hold this token. sure is false when one of them could not be read: it may hold this token too. */
export async function readTokenPositions(token: Address, now: bigint): Promise<{ rows: PositionRow[]; sure: boolean }> {
  const vault = vaultOrNull();
  if (!vault) return { rows: [], sure: true };
  try {
    return await positionRows(vault, await vaultLocks(vault), now, token);
  } catch (e) {
    console.error("locked positions", e);
    return { rows: [], sure: false };
  }
}

type Candidate = { token: Address; locks: (LockLike & { locker: Locker; by: Address })[] };
/** How many coins "the busiest" means. */
const BUSIEST = 10;

// kept outside the process, so a fresh server still has the last list; a refused read throws and leaves that list in place
const lastBusiest = unstable_cache(
  async () => {
    const coins = await busiestCoins(BUSIEST);
    if (!coins.length) throw new Error("the list of busiest coins was not answered");
    return { at: Date.now(), coins };
  },
  ["busiest-v1"],
  { revalidate: 300 },
);
/** Empty when the last full answer is more than an hour old: volumes go stale. */
const busiestNow = async () => {
  const last = await lastBusiest();
  return Date.now() - last.at < 3_600_000 ? last.coins : [];
};

export const after = (ms: number) => new Promise<null>((done) => setTimeout(done, ms, null));
/** How long the board waits for launches it has not seen before, all of them together: a page that is built ahead gives up after about a minute. What misses it is there on the next build. */
const LAUNCH_MS = 25_000;

const lockedOf = (rows: BoardRow[], token: Address) => {
  const r = rows.find((x) => x.token === token);
  return { percent: r?.percent ?? 0, quantum: r?.quantum ?? 0 };
};

async function busyRows(coins: { address: Address; symbol: string; volumeUsd: number }[], rows: BoardRow[], pairs: Pair[], now: bigint, at: bigint, late: Promise<null>): Promise<Busy[]> {
  const supplies = await askEach(client, { contracts: coins.map(({ address }) => ({ address, abi: erc20Abi, functionName: "totalSupply" }) as const) });
  // three at a time: each launch not seen before takes about thirty reads
  const queue = coins.map((_, i) => i);
  const devs: (Dev | null)[] = coins.map(() => null);
  const work = Promise.all([0, 1, 2].map(async () => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
      const supply = supplies[i];
      if (supply.status === "success") devs[i] = await readDev(coins[i].address, supply.result, at);
    }
  }));
  const pooled = Promise.all(coins.map(async (c, i) => { const s = supplies[i]; return s.status === "success" && (await poolsOf(pairs, c.address, s.result as bigint, now, at)).length > 0; }));
  await Promise.race([work, late]);
  const inPool = await pooled;
  return coins.map((c, i) => ({ pooled: inPool[i], token: c.address, symbol: c.symbol, volumeUsd: c.volumeUsd, ...lockedOf(rows, c.address), dev: devs[i] }));
}

async function buildBoard(): Promise<Board> {
  let complete = true;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const byToken = new Map<Address, Candidate>();
  /** every lock that has not opened yet, whether or not it counts */
  const running = new Map<Address, (LockLike & { pq?: true })[]>();
  const run = (token: Address, like: LockLike, pq?: true) => {
    if (!like.released && like.counted && (like.permanent || like.unlockTime > now)) running.set(token, [...(running.get(token) ?? []), { ...like, pq }]);
  };
  const add = (token: Address, locker: Locker, by: Address, like: LockLike) => {
    const c = byToken.get(token) ?? { token, locks: [] };
    c.locks.push({ ...like, locker, by });
    byToken.set(token, c);
  };

  const vault = vaultOrNull();
  const [q, snap, busy] = await Promise.allSettled([vault ? vaultLocks(vault) : Promise.resolve(null), readPinkSnapshot(), busiestNow()]);
  if (q.status === "rejected") {
    console.error("Q-Lock vault", q.reason);
    complete = false;
  }
  if (snap.status === "rejected") {
    console.error("PinkLock", snap.reason);
    complete = false;
  } else if (snap.value.failed) {
    console.error("PinkLock", snap.value.failed, "records did not answer");
    complete = false;
  }

  // a token can take back what it was locked with, so only what the vault still has is counted
  let backing = new Map<Address, { owed: bigint; held: bigint }>();
  if (vault && q.status === "fulfilled" && q.value) {
    const tokens = [...new Set(q.value.locks.flatMap((l) => (l.isNFT || l.released ? [] : [l.token])))];
    try {
      backing = await readBacking(client, tokens, vault);
    } catch (e) {
      console.error("vault balances", e);
      complete = false;
    }
    for (const l of stillThere(q.value.locks, backing)) {
      const like = { amount: l.amount, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, counted: l.counted };
      run(l.token, like, true);
      if (skipReason(like, now) === null) add(l.token, "Q-Lock", l.creator, like);
    }
  }
  if (snap.status === "fulfilled") {
    for (const r of snap.value.records) {
      const like = pinkLike(r, now);
      run(r.token, like);
      if (skipReason(like, now) === null) add(r.token, "PinkLock", r.owner, like);
    }
  }

  const at = await client.getBlockNumber().catch(() => null);
  if (at === null) complete = false;
  // a pool whose lock record is missing would be a pool nobody mentions
  const listed = q.status === "fulfilled" && snap.status === "fulfilled" && !snap.value.failed;
  const pairs = listed ? await pairsAmong(client, [...running.keys()]).catch((e) => (console.error("pool tokens", e), null)) : null;

  const tokens = [...running.keys()];
  const info = await askEach(client, {
    per: 5,
    contracts: tokens.flatMap((address) => [
      { address, abi: erc20Abi, functionName: "totalSupply" } as const,
      { address, abi: erc20Abi, functionName: "symbol" } as const,
      { address, abi: erc20Abi, functionName: "name" } as const,
      { address, abi: pairAbi, functionName: "token0" } as const,
      { address, abi: erc20Abi, functionName: "decimals" } as const,
    ]),
  });

  if (unanswered(info)) {
    console.error("token details: part of the read was not answered");
    complete = false;
  }

  type Draft = { row: Omit<BoardRow, "value" | "market" | "held" | "byLaunch">; amount: number | null; supply: bigint };
  const drafts = new Map<Address, Draft>();
  const soon: Board["soon"] = [];
  tokens.forEach((token, i) => {
    const facts = info.slice(i * 5, i * 5 + 5);
    if (unanswered(facts)) return;
    const [supply, symbol, name, token0, decimals] = facts;
    // A liquidity token's supply is the pool's, not the project's, so its share says nothing about the coin. Its lock is on the coin's own page.
    if (token0.status === "success" || supply.status !== "success") return;
    const total = supply.result as bigint;
    const c = byToken.get(token);
    const near = soonOf(running.get(token)!, total, now);
    if (near) soon.push({ token, soon: near });
    if (!c) return;
    const j = judge(c.locks, total, now);
    const pq = judge(c.locks.filter((l) => l.locker === "Q-Lock"), total, now);
    drafts.set(token, {
      row: {
        token,
        name: name.status === "success" ? (name.result as string) : null,
        symbol: symbol.status === "success" ? (symbol.result as string) : null,
        percent: j.percent,
        quantum: pq.percent,
        quantumNearest: pq.nearest,
        lockers: [...new Set(c.locks.map((l) => l.locker))],
        nearest: j.nearest,
        locks: j.counted,
        parts: j.parts,
        quantumParts: pq.parts,
      },
      amount: decimals.status === "success" ? Number(formatUnits(j.locked, decimals.result as number)) : null,
      supply: total,
    });
  });
  const small = [...drafts.values()].filter((d) => d.row.percent < MIN_PERCENT).map((d) => d.row.token);
  // no cut here: the totals and the liquidity order need every token that counts
  const ranked = [...drafts.values()].filter((d) => d.row.percent >= MIN_PERCENT).sort((a, b) => b.row.percent - a.row.percent);
  const asked = ranked.flatMap(({ row, supply }) => walletsBehind(byToken.get(row.token)!.locks, now).map((wallet) => ({ token: row.token, wallet, supply })));
  const makers = (token: Address) => byToken.get(token)!.locks.filter((l) => l.locker === "Q-Lock");
  const [markets, balances] = await Promise.all([readListed(ranked.map((d) => d.row.token)), at === null ? asked.map(() => null) : heldBy(client, asked, at)]);
  const late = after(LAUNCH_MS);
  const launching = Promise.all(ranked.map(({ row, supply }) => (row.quantum > 0 ? byLaunch(row.token, makers(row.token), supply, late) : null)));
  const found = ranked.map(({ row, amount }): BoardRow => {
    const market = markets.get(row.token) ?? null;
    const held = balances.filter((_, i) => asked[i].token === row.token);
    return { ...row, market, byLaunch: null, held: sumHeld(held), value: market?.priceUsd && amount !== null ? market.priceUsd * amount : null };
  });

  // with a hole in the lock records, "no lock" would be a guess
  const sure = complete && pairs !== null && at !== null;
  let own: Board["vault"] = null;
  let positions: PositionRow[] = [];
  if (vault && q.status === "fulfilled" && q.value) {
    const [newest, held] = await Promise.all([vaultRows(vault, q.value.locks.filter((l) => l.isNFT || l.released || (backing.get(l.token)?.held ?? 0n) >= (backing.get(l.token)?.owed ?? 1n))), positionRows(vault, q.value, now)]);
    const lead = found.filter((r) => r.quantum >= MIN_PERCENT).sort((a, b) => b.quantum - a.quantum)[0];
    const biggest = lead && q.value.locks.filter((l) => !l.isNFT && l.token === lead.token && skipReason({ ...l, amount: l.isNFT ? 0n : l.amount }, now) === null).sort((a, b) => (!a.isNFT && !b.isNFT && a.amount > b.amount ? -1 : 1))[0];
    const publicKey = biggest ? await readLockKey(biggest, vault) : null;
    own = { address: vault, total: q.value.total, block: q.value.block, rows: newest, key: lead && publicKey ? { name: lead.symbol ?? shortAddress(lead.token), publicKey } : null };
    positions = held.rows;
    if (!held.sure) {
      console.error("locked positions: part of them did not answer");
      complete = false;
    }
  }
  const busiest = sure && busy.status === "fulfilled" ? await busyRows(busy.value, found, pairs, now, at, late).catch((e) => (console.error("busiest", e), [])) : [];
  const launched = await launching;
  const rows = found.map((r, i) => ({ ...r, byLaunch: launched[i] }));
  const per = new Map<Address, number>();
  if (snap.status === "fulfilled") for (const r of snap.value.records) per.set(r.token, (per.get(r.token) ?? 0) + 1);
  const scanned = snap.status === "fulfilled" ? { records: snap.value.records.length, tokens: per.size, most: Math.max(0, ...per.values()) } : null;
  return { vault: own, rows, positions, busiest, scanned, pairs, small, soon, at, readAt: Number(now), block: snap.status === "fulfilled" ? snap.value.block : null, complete };
}

/**
 * The board every page shares. Cached, so the home page is served with its rows in it and refreshed behind the visitor once a minute.
 * A partial read says it is partial, and it or one without any price is replaced after 30 seconds.
 */
export async function readBoard(): Promise<Board> {
  "use cache";
  let b: Board;
  try {
    b = await buildBoard();
  } catch (e) {
    console.error("board", e);
    b = { vault: null, rows: [], positions: [], busiest: [], scanned: null, pairs: null, small: [], soon: [], at: null, readAt: Math.floor(Date.now() / 1000), block: null, complete: false };
  }
  cacheLife(b.complete && b.busiest.length && b.rows.some((r) => r.market) ? { stale: 60, revalidate: 60, expire: 3600 } : { stale: 0, revalidate: RETRY_MS / 1000, expire: 60 });
  return b;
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
