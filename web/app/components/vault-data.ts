import { cacheLife, unstable_cache } from "next/cache";
import { erc20Abi, formatUnits, parseAbi, type Address, type Hex } from "viem";
import { findLaunch } from "@/lib/launch";
import { client, type TokenScan } from "@/lib/scan";
import { vaultAbi } from "@/lib/vault/abi";
import { CHAIN_ID, NFT_MANAGERS, positionKind, VaultConfigError, vaultAddress } from "@/lib/vault/config";
import { signedLock, type SignedLock } from "@/lib/vault/onchain";
import { findLockEvent, findLockTx, readAllLocks, readPayout, readTokenLocks, type AllLocks, type LockInfo } from "@/lib/vault/read";
import { busiestCoins, readListed, type Market } from "@/lib/market";
import { readPinkSnapshot, readPinkToken, RETRY_MS, schedule, type PinkSchedule } from "@/lib/pinklock";
import { answered, askEach, unanswered } from "@/lib/rpc";
import { shortAddress } from "./address";
import { fmtAmount } from "./format";
import { inSteps, judge, MIN_PERCENT, percentOf, pinkLike, skipReason, tally, toStatus, walletsBehind, type Held, type Judgement, type LockLike, type LockStatus } from "./proof";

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

type Source = { ok: true; block: bigint; locks: LockView[] } | { ok: false; reason: string; quiet: boolean };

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
    for (;;) {
      const p = await readTokenLocks(client, token, { offset, limit: 1000n, vault });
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
    return { ok: true, block, locks: views };
  } catch (e) {
    return unreadable("The Q-Lock vault", e);
  }
}

async function pinkSource(token: Address, now: bigint): Promise<Source> {
  try {
    const snap = await readPinkToken(token);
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
  /** at most SHOWN from each source */
  locks: LockView[];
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

/** Everything the proof page shows about locks for one token, from the Q-Lock vault and PinkLock, read live. */
export async function readProof(scan: TokenScan, now: bigint): Promise<Proof> {
  const [q, p] = await Promise.all([qlockSource(scan.address, now), pinkSource(scan.address, now)]);
  const ok = [q, p].filter((s) => s.ok);
  if (!ok.length) return { status: { state: "unavailable", reason: "Lock records cannot be read right now." }, judgement: null, quantumPercent: 0, opens: { quantum: null, wallet: null }, locks: [], held: null, backed: null, skipped: 0, blocks: {}, notes: [] };
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const t = tally(ok.map((s) => s.locks), supply, now, SHOWN);
  const notes = [q, p].flatMap((s) => (!s.ok && !s.quiet ? [s.reason] : []));
  const wallets = walletsBehind(ok.flatMap((s) => s.locks.map((l) => ({ ...l, by: l.pq?.creator ?? l.pink!.owner }))), now);
  const vault = vaultOrNull();
  const [held, backed] = await Promise.all([
    heldBy(wallets.map((wallet) => ({ token: scan.address, wallet, supply }))),
    vault && t.quantumPercent > 0
      ? readPayout(client, scan.address, 0n, vault).then(
          (v) => (v.held < v.owed ? percentOf(v.held, v.owed) : null),
          (e) => (console.error("vault balance", e), null),
        )
      : null,
  ]);
  return { ...t, backed, held: sumHeld(held), status: toStatus(t.judgement, notes.join(" ")), blocks: { qlock: q.ok ? q.block : undefined, pink: p.ok ? p.block : undefined }, notes };
}

const sumHeld = (shares: (number | null)[]): Held | null => (shares.length && shares[0] !== null ? { percent: shares.reduce<number>((a, b) => a + (b ?? 0), 0), wallets: shares.length } : null);

/** The wallet that launched a coin and what it holds right now, both from the chain. */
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
export async function readDev(token: Address, supply: bigint): Promise<Dev | null> {
  try {
    const { wallet, tx } = await launchOf(token);
    const [percent] = await heldBy([{ token, wallet, supply }]);
    return percent === null ? null : { wallet, tx, percent };
  } catch (e) {
    console.error("launch", token, e instanceof Error ? e.message.split("\n")[0] : e);
    return null;
  }
}

/** Share of supply each wallet holds of a token right now. All null when X Layer did not answer some of it; null for a token that refuses to say. */
async function heldBy(asked: { token: Address; wallet: Address; supply: bigint }[]): Promise<(number | null)[]> {
  if (!asked.length) return [];
  try {
    const res = answered(await askEach(client, { contracts: asked.map(({ token, wallet }) => ({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }) as const) }));
    return asked.map(({ supply }, i) => (res[i].status === "success" ? percentOf(res[i].result as bigint, supply) : null));
  } catch (e) {
    console.error("balances of the locking wallets", e);
    return asked.map(() => null);
  }
}

const pairAbi = parseAbi([
  "function token0() view returns (address)",
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function getPoolAndPositionInfo(uint256 tokenId) view returns (PoolKey poolKey, uint256 info)",
]);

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
  /** unix seconds the newest of these locks was made, null when only the vault holds them: it records a block instead */
  made: bigint | null;
  locks: number;
  /** some of it opens in steps rather than on one date */
  vesting: boolean;
  /** dollars, null when nobody quotes a price */
  value: number | null;
  market: Market | null;
};
/** One of the busiest coins. dev is null when its launch could not be read. */
export type Busy = { token: Address; symbol: string; locked: boolean; volumeUsd: number; dev: Dev | null };
export type Side = { address: Address; symbol: string };
export type PositionRow = { key: string; id: bigint; kind: string; tokenId: bigint; pair: [Side, Side] | null; unlockTime: bigint; permanent: boolean; tx: Hex | null };
/** One lock in our own vault, released ones included. */
export type VaultRow = { id: bigint; token: Address; symbol: string | null; what: string; unlockTime: bigint; permanent: boolean; released: boolean; ours: boolean; isNFT: boolean; tx: Hex };
export type Board = {
  /** null until the vault address is set, or when the vault did not answer */
  vault: { address: Address; total: bigint; block: bigint; rows: VaultRow[]; /** the key behind the first post-quantum coin on the board: never just the newest lock, which anyone can make of any token */ key: { name: string; publicKey: Hex } | null } | null;
  /** every coin with a lock that counts */
  rows: BoardRow[];
  positions: PositionRow[];
  /** the coins with the most volume over 24 hours and whether a lock that counts was found. Empty when the source or a locker did not answer. */
  busiest: Busy[];
  /** lock records read on PinkLock and how many different tokens they are for */
  scanned: { records: number; tokens: number } | null;
  /** unix seconds: ages and "soon" are measured from here, so a cached page agrees with itself */
  readAt: number;
  /** block the PinkLock records were read at */
  block: bigint | null;
  /** false when a locker could not be read, so a missing row is not read as "no locks" */
  complete: boolean;
};

/** The vault's locks at most 30 seconds old: the board, the proof page and its image all ask. */
let all: { at: number; p: Promise<AllLocks> } | undefined;
function vaultLocks(vault: Address): Promise<AllLocks> {
  if (!all || Date.now() - all.at > 30_000) {
    const entry = { at: Date.now(), p: readAllLocks(client, { vault }) };
    entry.p.catch(() => all === entry && (all = undefined));
    all = entry;
  }
  return all.p;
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
    return [{ id: l.id, token: l.token, symbol: !l.isNFT && symbol.status === "success" ? (symbol.result as string) : null, what, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, ours: l.creator === admin, isNFT: l.isNFT, tx: e.value.tx }];
  });
}

/** The newest 20 locked Uniswap positions that still count, for one token or for all, with the two tokens of each pool. */
async function positionRows(vault: Address, locks: LockInfo[], now: bigint, token?: Address): Promise<PositionRow[]> {
  const nfts = locks
    .flatMap((l) => (l.isNFT && positionKind(l.token) && skipReason({ amount: 0n, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, counted: l.counted }, now) === null ? [l] : []))
    .reverse();
  if (!nfts.length) return [];
  // every position is looked at before the limit when a token is given, so other tokens' newer ones cannot push it out
  const asked = token ? nfts : nfts.slice(0, 20);
  const pools = await Promise.allSettled(
    asked.map(async (l): Promise<[Address, Address]> => {
      if (l.token === NFT_MANAGERS.uniswapV3) {
        const p = await client.readContract({ address: l.token, abi: pairAbi, functionName: "positions", args: [l.tokenId] });
        return [p[2], p[3]];
      }
      const [key] = await client.readContract({ address: l.token, abi: pairAbi, functionName: "getPoolAndPositionInfo", args: [l.tokenId] });
      return [key.currency0, key.currency1];
    }),
  );
  const held = asked
    .map((lock, i) => ({ lock, pool: pools[i].status === "fulfilled" ? pools[i].value : null }))
    .filter((r) => !token || r.pool?.includes(token))
    .slice(0, 20);
  const txs = await Promise.allSettled(held.map((r) => findLockTx(client, r.lock, vault)));
  const tokens = [...new Set(held.flatMap((r) => r.pool ?? []))];
  const symbols = await askEach(client, { contracts: tokens.map((address) => ({ address, abi: erc20Abi, functionName: "symbol" }) as const) });
  const side = (address: Address): Side => {
    const s = symbols[tokens.indexOf(address)];
    return { address, symbol: /^0x0{40}$/.test(address) ? "OKB" : s?.status === "success" ? s.result : shortAddress(address) };
  };
  return held.map(({ lock: l, pool }, i) => {
    const tx = txs[i];
    return { key: `n${l.id}`, id: l.id, kind: positionKind(l.token)!, tokenId: l.tokenId, pair: pool && [side(pool[0]), side(pool[1])], unlockTime: l.unlockTime, permanent: l.permanent, tx: tx.status === "fulfilled" ? tx.value : null };
  });
}

/** Locked liquidity positions that hold this token. */
export async function readTokenPositions(token: Address, now: bigint): Promise<PositionRow[]> {
  const vault = vaultOrNull();
  if (!vault) return [];
  try {
    return await positionRows(vault, (await vaultLocks(vault)).locks, now, token);
  } catch (e) {
    console.error("locked positions", e);
    return [];
  }
}

type Candidate = { token: Address; locks: (LockLike & { locker: Locker; by: Address })[]; made: bigint | null; vesting: boolean };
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

/** How long the board waits for launches it has not seen before. What misses it is there on the next build. */
const LAUNCH_MS = 25_000;

async function busyRows(coins: { address: Address; symbol: string; volumeUsd: number }[], rows: BoardRow[]): Promise<Busy[]> {
  const supplies = await askEach(client, { contracts: coins.map(({ address }) => ({ address, abi: erc20Abi, functionName: "totalSupply" }) as const) });
  const late = new Promise<null>((done) => setTimeout(done, LAUNCH_MS, null));
  // three at a time: each launch not seen before takes about thirty reads
  const queue = coins.map((_, i) => i);
  const devs: (Dev | null)[] = coins.map(() => null);
  const work = Promise.all([0, 1, 2].map(async () => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
      const supply = supplies[i];
      if (supply.status === "success") devs[i] = await readDev(coins[i].address, supply.result);
    }
  }));
  await Promise.race([work, late]);
  return coins.map((c, i) => ({ token: c.address, symbol: c.symbol, volumeUsd: c.volumeUsd, locked: rows.some((r) => r.token === c.address), dev: devs[i] }));
}

async function buildBoard(): Promise<Board> {
  let complete = true;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const byToken = new Map<Address, Candidate>();
  const add = (token: Address, locker: Locker, by: Address, like: LockLike, vesting = false, made: bigint | null = null) => {
    const c = byToken.get(token) ?? { token, locks: [], made: null, vesting: false };
    if (made !== null && (c.made === null || made > c.made)) c.made = made;
    c.locks.push({ ...like, locker, by });
    c.vesting ||= vesting;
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

  if (q.status === "fulfilled" && q.value) {
    for (const l of q.value.locks) {
      if (l.isNFT) continue;
      const like = { amount: l.amount, unlockTime: l.unlockTime, permanent: l.permanent, released: l.released, counted: l.counted };
      if (skipReason(like, now) === null) add(l.token, "Q-Lock", l.creator, like);
    }
  }
  if (snap.status === "fulfilled") {
    for (const r of snap.value.records) {
      const like = pinkLike(r, now);
      if (skipReason(like, now) === null) add(r.token, "PinkLock", r.owner, like, inSteps(r), r.lockDate);
    }
  }

  const tokens = [...byToken.keys()];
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

  type Draft = { row: Omit<BoardRow, "value" | "market" | "held">; amount: number | null; supply: bigint };
  const drafts = new Map<Address, Draft>();
  tokens.forEach((token, i) => {
    const facts = info.slice(i * 5, i * 5 + 5);
    if (unanswered(facts)) return;
    const [supply, symbol, name, token0, decimals] = facts;
    // A liquidity token's supply is the pool's, not the project's, so its share says nothing about the dev's coins.
    if (token0.status === "success" || supply.status !== "success") return;
    const c = byToken.get(token)!;
    const total = supply.result as bigint;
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
        made: c.made,
        locks: j.counted,
        vesting: c.vesting,
      },
      amount: decimals.status === "success" ? Number(formatUnits(j.locked, decimals.result as number)) : null,
      supply: total,
    });
  });
  // no cut here: the totals and the liquidity order need every token that counts
  const ranked = [...drafts.values()].filter((d) => d.row.percent >= MIN_PERCENT).sort((a, b) => b.row.percent - a.row.percent);
  const asked = ranked.flatMap(({ row, supply }) => walletsBehind(byToken.get(row.token)!.locks, now).map((wallet) => ({ token: row.token, wallet, supply })));
  const [markets, balances] = await Promise.all([readListed(ranked.map((d) => d.row.token)), heldBy(asked)]);
  const rows = ranked.map(({ row, amount }): BoardRow => {
    const market = markets.get(row.token) ?? null;
    const held = balances.filter((_, i) => asked[i].token === row.token);
    return { ...row, market, held: sumHeld(held), value: market?.priceUsd && amount !== null ? market.priceUsd * amount : null };
  });

  let own: Board["vault"] = null;
  let positions: PositionRow[] = [];
  if (vault && q.status === "fulfilled" && q.value) {
    const [newest, held] = await Promise.all([vaultRows(vault, q.value.locks), positionRows(vault, q.value.locks, now)]);
    const lead = rows.filter((r) => r.quantum >= MIN_PERCENT).sort((a, b) => b.quantum - a.quantum)[0];
    const biggest = lead && q.value.locks.filter((l) => !l.isNFT && l.token === lead.token && skipReason({ ...l, amount: l.isNFT ? 0n : l.amount }, now) === null).sort((a, b) => (!a.isNFT && !b.isNFT && a.amount > b.amount ? -1 : 1))[0];
    const publicKey = biggest ? await readLockKey(biggest, vault) : null;
    own = { address: vault, total: q.value.total, block: q.value.block, rows: newest, key: lead && publicKey ? { name: lead.symbol ?? shortAddress(lead.token), publicKey } : null };
    positions = held;
  }
  // with a hole in the lock records, "no lock" would be a guess
  const busiest = complete && busy.status === "fulfilled" ? await busyRows(busy.value, rows) : [];
  const scanned = snap.status === "fulfilled" ? { records: snap.value.records.length, tokens: new Set(snap.value.records.map((r) => r.token)).size } : null;
  return { vault: own, rows, positions, busiest, scanned, readAt: Number(now), block: snap.status === "fulfilled" ? snap.value.block : null, complete };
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
    b = { vault: null, rows: [], positions: [], busiest: [], scanned: null, readAt: Math.floor(Date.now() / 1000), block: null, complete: false };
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
