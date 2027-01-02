import { erc20Abi, getAddress, type Address, type Hex, type PublicClient } from "viem";
import { answered, askEach } from "../rpc.ts";
import { SIGNED_FOR } from "./digest.ts";
import { erc721Abi, vaultAbi } from "./abi.ts";
import { isAllowedNft, NftNotAllowedError, PERMANENT, vaultAddress } from "./config.ts";

type RawLock = { token: Address; unlockTime: bigint; released: boolean; isNFT: boolean; creator: Address; lockedAtBlock: bigint; amount: bigint; mlDsaPkHash: Hex; slhDsaPk: Hex };

type LockBase = {
  id: bigint;
  token: Address;
  unlockTime: bigint;
  permanent: boolean;
  /** the only thing that closes a lock: a passed unlock time or a zero balance does not */
  released: boolean;
  creator: Address;
  /** block the lock was made in: look its transaction up with findLockTx */
  lockedAtBlock: bigint;
  mlDsaPkHash: Hex;
  slhDsaPk: Hex;
  /** whether this lock should be counted as tokens held in the vault */
  counted: boolean;
  /** every read behind this lock was made at this block */
  block: bigint;
};
/** amount is what is still locked. */
export type Erc20Lock = LockBase & { isNFT: false; amount: bigint };
/**
 * tokenId is the contract's amount field. counted needs the newest lock for that id and the vault owning the id,
 * because an id can leave and be locked again, and older locks of it stay unreleased on chain.
 */
export type NftLock = LockBase & { isNFT: true; tokenId: bigint; newest: boolean; vaultOwns: boolean };
export type LockInfo = Erc20Lock | NftLock;

const ID_PAGE = 1000n;
const CHUNK = 500;

const nftKey = (token: Address, tokenId: bigint) => `${token.toLowerCase()}:${tokenId}`;

const rawLocks = async (client: PublicClient, vault: Address, ids: bigint[], block: bigint) => {
  const out: RawLock[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK).map((id) => ({ address: vault, abi: vaultAbi, functionName: "getLock", args: [id] }) as const);
    out.push(...((await client.multicall({ contracts: part, allowFailure: false, blockNumber: block })) as RawLock[]));
  }
  return out;
};

async function idsFrom(client: PublicClient, vault: Address, token: Address, from: bigint, total: bigint, block: bigint) {
  const ids: bigint[] = [];
  for (let o = from; o < total; o += ID_PAGE) {
    ids.push(...(await client.readContract({ address: vault, abi: vaultAbi, functionName: "locksOf", args: [token, o, ID_PAGE], blockNumber: block })));
  }
  return ids;
}

/** newestOf maps token:tokenId to the highest lock id for it, over every lock of that token from the first one given on. */
async function describe(client: PublicClient, vault: Address, ids: bigint[], raws: RawLock[], newestOf: Map<string, bigint>, block: bigint): Promise<LockInfo[]> {
  const owned = new Map<string, boolean>();
  const nfts = [...new Map(raws.filter((r) => r.isNFT).map((r) => [nftKey(r.token, r.amount), r])).values()];
  for (let i = 0; i < nfts.length; i += CHUNK) {
    const part = nfts.slice(i, i + CHUNK);
    const owners = answered(await askEach(client, { contracts: part.map((r) => ({ address: r.token, abi: erc721Abi, functionName: "ownerOf", args: [r.amount] }) as const), blockNumber: block }));
    part.forEach((r, j) => owned.set(nftKey(r.token, r.amount), owners[j].status === "success" && owners[j].result.toLowerCase() === vault.toLowerCase())); // a burned id reverts
  }
  return raws.map((r, i): LockInfo => {
    const base = {
      id: ids[i],
      token: getAddress(r.token),
      unlockTime: r.unlockTime,
      permanent: r.unlockTime === PERMANENT,
      released: r.released,
      creator: getAddress(r.creator),
      lockedAtBlock: r.lockedAtBlock,
      mlDsaPkHash: r.mlDsaPkHash,
      slhDsaPk: r.slhDsaPk,
      block,
    };
    if (!r.isNFT) return { ...base, isNFT: false, amount: r.amount, counted: !r.released };
    const key = nftKey(r.token, r.amount);
    const newest = newestOf.get(key) === ids[i];
    const vaultOwns = owned.get(key) === true;
    return { ...base, isNFT: true, tokenId: r.amount, newest, vaultOwns, counted: !r.released && newest && vaultOwns };
  });
}

/** The vault keeps its newest-lock-per-id map private: rebuild it from the token's lock list from position first on. */
async function newestFrom(client: PublicClient, vault: Address, token: Address, first: bigint, total: bigint, block: bigint) {
  const newest = new Map<string, bigint>();
  const tail = await idsFrom(client, vault, token, first, total, block);
  (await rawLocks(client, vault, tail, block)).forEach((r, i) => r.isNFT && newest.set(nftKey(r.token, r.amount), tail[i]));
  return newest;
}

export async function readLock(client: PublicClient, id: bigint, vault: Address = vaultAddress()): Promise<LockInfo> {
  const block = await client.getBlockNumber();
  const count = await client.readContract({ address: vault, abi: vaultAbi, functionName: "lockCount", blockNumber: block });
  if (id >= count) throw new Error(`lock ${id} does not exist: the vault has ${count} locks`);
  const [raw] = await rawLocks(client, vault, [id], block);
  let newest = new Map<string, bigint>();
  if (raw.isNFT) {
    const total = await client.readContract({ address: vault, abi: vaultAbi, functionName: "lockCountOf", args: [raw.token], blockNumber: block });
    const all = await idsFrom(client, vault, raw.token, 0n, total, block);
    newest = await newestFrom(client, vault, raw.token, BigInt(all.indexOf(id)), total, block);
  }
  return (await describe(client, vault, [id], [raw], newest, block))[0];
}

export type TokenLocks = {
  token: Address;
  block: bigint;
  /** locks ever made for this token, dust included: anyone can add one */
  total: bigint;
  offset: bigint;
  locks: LockInfo[];
  /** offset for the next page, null at the end */
  nextOffset: bigint | null;
};

/** One page, oldest first. */
export async function readTokenLocks(client: PublicClient, token: Address, o: { offset?: bigint; limit?: bigint; vault?: Address; block?: bigint } = {}): Promise<TokenLocks> {
  const vault = o.vault ?? vaultAddress();
  const offset = o.offset ?? 0n;
  const block = o.block ?? (await client.getBlockNumber());
  const total = await client.readContract({ address: vault, abi: vaultAbi, functionName: "lockCountOf", args: [token], blockNumber: block });
  const ids = [...(await client.readContract({ address: vault, abi: vaultAbi, functionName: "locksOf", args: [token, offset, o.limit ?? 50n], blockNumber: block }))];
  const raws = await rawLocks(client, vault, ids, block);
  const first = raws.findIndex((r) => r.isNFT);
  const newest = first >= 0 ? await newestFrom(client, vault, token, offset + BigInt(first), total, block) : new Map<string, bigint>();
  const locks = await describe(client, vault, ids, raws, newest, block);
  const next = offset + BigInt(ids.length);
  return { token: getAddress(token), block, total, offset, locks, nextOffset: next < total ? next : null };
}

export type AllLocks = { block: bigint; total: bigint; locks: LockInfo[] };

/** Every lock the vault holds, oldest first, from lockCount and getLock batched through multicall, all at one block. */
export async function readAllLocks(client: PublicClient, o: { vault?: Address } = {}): Promise<AllLocks> {
  const vault = o.vault ?? vaultAddress();
  const block = await client.getBlockNumber();
  const total = await client.readContract({ address: vault, abi: vaultAbi, functionName: "lockCount", blockNumber: block });
  const ids = Array.from({ length: Number(total) }, (_, i) => BigInt(i));
  const raws = await rawLocks(client, vault, ids, block);
  const newest = new Map<string, bigint>();
  raws.forEach((r, i) => r.isNFT && newest.set(nftKey(r.token, r.amount), ids[i]));
  return { block, total, locks: await describe(client, vault, ids, raws, newest, block) };
}

/** Whether a release took its amount out of the lock. A token that charges the sender on top takes more out than was asked for. */
export const wasReleased = (before: LockInfo, after: LockInfo, amount: bigint) => after.released || (!after.isNFT && !before.isNFT && after.amount <= before.amount - amount);

/** The deadline to sign into a lock or a release: counted from the chain's clock, which is the one the vault checks. */
export const signedUntil = async (client: PublicClient) => (await client.getBlock()).timestamp + SIGNED_FOR;

/** What a token's locks add up to, what the vault has of it, and so what a release of amount pays. A token can shrink the vault's balance by itself; then every release pays its share of what is left. */
export async function readPayout(client: PublicClient, token: Address, amount: bigint, vault: Address = vaultAddress()) {
  const [owed, held] = await client.multicall({
    allowFailure: false,
    contracts: [{ address: vault, abi: vaultAbi, functionName: "owed", args: [token] } as const, { address: token, abi: erc20Abi, functionName: "balanceOf", args: [vault] } as const],
  });
  return { owed, held, pays: held < owed ? (amount * held) / owed : amount };
}

/** What the vault has of each token against what it owes its lockers. A token that refuses to say counts as gone; silence from X Layer throws. */
export async function readBacking(client: PublicClient, tokens: Address[], vault: Address = vaultAddress(), blockNumber?: bigint): Promise<Map<Address, { owed: bigint; held: bigint }>> {
  const res = answered(
    await askEach(client, { per: 2, blockNumber, contracts: tokens.flatMap((t) => [{ address: vault, abi: vaultAbi, functionName: "owed", args: [t] } as const, { address: t, abi: erc20Abi, functionName: "balanceOf", args: [vault] } as const]) }),
  );
  return new Map(tokens.map((t, i) => [t, { owed: res[i * 2].status === "success" ? (res[i * 2].result as bigint) : 1n, held: res[i * 2].status === "success" && res[i * 2 + 1].status === "success" ? (res[i * 2 + 1].result as bigint) : 0n }]));
}

/** ERC-20 locks with only what the vault still has of them: a token can take back what was locked. Locks of a token nobody asked about are left out. */
export const stillThere = (locks: LockInfo[], backing: Map<Address, { owed: bigint; held: bigint }>): Erc20Lock[] =>
  locks.flatMap((l) => {
    const b = backing.get(l.token);
    return l.isNFT || !b ? [] : [b.held < b.owed ? { ...l, amount: (l.amount * b.held) / b.owed } : l];
  });

/** The vault's current fee for a new lock, in OKB wei. Read it right before building the lock call: lock() reverts unless msg.value equals it. */
export const readLockFee = (client: PublicClient, vault: Address = vaultAddress()) =>
  client.readContract({ address: vault, abi: vaultAbi, functionName: "lockFee" });

/** The transaction that made this lock and the amount it put in, from the Locked event at lockedAtBlock (one block of logs). */
export async function findLockEvent(client: PublicClient, lock: Pick<LockInfo, "id" | "lockedAtBlock">, vault: Address = vaultAddress()): Promise<{ tx: Hex; amount: bigint }> {
  const logs = await client.getContractEvents({ address: vault, abi: vaultAbi, eventName: "Locked", args: { id: lock.id }, fromBlock: lock.lockedAtBlock, toBlock: lock.lockedAtBlock });
  if (logs.length !== 1 || !logs[0].transactionHash) throw new Error(`no Locked event for lock ${lock.id} at block ${lock.lockedAtBlock}`);
  return { tx: logs[0].transactionHash, amount: logs[0].args.amount! };
}

export const findLockTx = async (client: PublicClient, lock: Pick<LockInfo, "id" | "lockedAtBlock">, vault: Address = vaultAddress()): Promise<Hex> => (await findLockEvent(client, lock, vault)).tx;

/**
 * Whether the vault will treat token as an NFT, decided the way the vault does (ERC165Checker for ERC-721).
 * Throws for an NFT collection other than the Uniswap V3 and V4 position managers.
 */
export async function checkLockTarget(client: PublicClient, token: Address): Promise<"erc20" | "nft"> {
  const ask = (id: Hex) => ({ address: token, abi: erc721Abi, functionName: "supportsInterface", args: [id] }) as const;
  const [erc165, none, erc721] = answered(await client.multicall({ contracts: [ask("0x01ffc9a7"), ask("0xffffffff"), ask("0x80ac58cd")], allowFailure: true }));
  const isNft = erc165.result === true && none.result === false && erc721.result === true;
  if (isNft && !isAllowedNft(token)) throw new NftNotAllowedError(`${token} is an NFT collection that is not supported: only Uniswap V3 and V4 positions can be locked`);
  return isNft ? "nft" : "erc20";
}
