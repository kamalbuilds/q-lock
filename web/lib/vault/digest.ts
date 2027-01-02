import { encodeAbiParameters, keccak256, parseAbiParameters, stringToHex, type Address, type Hex } from "viem";
import { CHAIN_ID, vaultAddress } from "./config.ts";
import type { LockInfo } from "./read.ts";

// Byte for byte what PQLockVault.lockDigest, extendDigest and unlockDigest compute. Every field is passed in by the caller,
// so the user signs the values the app displayed. Nothing here asks an RPC.

const tag = (s: string) => keccak256(stringToHex(s));
const LOCK_TAG = tag("PQLockVault.lock.v1");
const EXTEND_TAG = tag("PQLockVault.extend.v1");
const UNLOCK_TAG = tag("PQLockVault.unlock.v1");

const LOCK_T = parseAbiParameters("bytes32, uint256, address, address, address, uint256, uint64, bytes32, bytes32, uint64");
const EXTEND_T = parseAbiParameters("bytes32, uint256, address, uint256, uint64, uint256, uint64, uint64");
const UNLOCK_T = parseAbiParameters("bytes32, uint256, address, uint256, uint64, uint256, address, uint256, uint64");

/** Chain and vault the signature is bound to. Defaults: X Layer and NEXT_PUBLIC_VAULT_ADDRESS. */
export type Domain = { vault?: Address; chainId?: number | bigint };
const dom = (d: Domain) => ({ chainId: BigInt(d.chainId ?? CHAIN_ID), vault: d.vault ?? vaultAddress() });

/** Names both keys, so neither can be swapped on the way to the vault. */
export function lockDigest(p: Domain & { creator: Address; token: Address; amount: bigint; unlockTime: bigint; mlDsaPkHash: Hex; slhDsaPk: Hex; deadline: bigint }): Hex {
  const { chainId, vault } = dom(p);
  return keccak256(encodeAbiParameters(LOCK_T, [LOCK_TAG, chainId, vault, p.creator, p.token, p.amount, p.unlockTime, p.mlDsaPkHash, p.slhDsaPk, p.deadline]));
}

/** How long a signature can be used, in seconds. For a lock that has to cover the approval too, which is mined after signing. */
export const SIGNED_FOR = 1800n;

/**
 * currentUnlockTime and locked are what the lock says now, so every extension and release voids older signatures. deadline is the
 * last second, in chain time, at which the signature works.
 */
export function extendDigest(p: Domain & { id: bigint; currentUnlockTime: bigint; newUnlockTime: bigint; locked: bigint; deadline: bigint }): Hex {
  if (p.newUnlockTime <= p.currentUnlockTime) throw new Error("an extension must move the unlock time later");
  const { chainId, vault } = dom(p);
  return keccak256(encodeAbiParameters(EXTEND_T, [EXTEND_TAG, chainId, vault, p.id, p.currentUnlockTime, p.locked, p.newUnlockTime, p.deadline]));
}

/** locked is what the lock still holds (the token id for an NFT), amount is what this release pays out. */
export function unlockDigest(p: Domain & { id: bigint; currentUnlockTime: bigint; locked: bigint; to: Address; amount: bigint; deadline: bigint }): Hex {
  const { chainId, vault } = dom(p);
  return keccak256(encodeAbiParameters(UNLOCK_T, [UNLOCK_TAG, chainId, vault, p.id, p.currentUnlockTime, p.locked, p.to, p.amount, p.deadline]));
}

/** unlockDigest for a lock read with readLock, refusing releases the contract would reject. An NFT leaves whole. */
export function unlockDigestForLock(lock: LockInfo, to: Address, amount: bigint, deadline: bigint, d: Domain = {}): Hex {
  const { vault } = dom(d);
  if (lock.released) throw new Error("this lock is already released");
  if (/^0x0{40}$/i.test(to) || to.toLowerCase() === vault.toLowerCase()) throw new Error("bad recipient");
  const locked = lock.isNFT ? lock.tokenId : lock.amount;
  if (lock.isNFT ? amount !== locked : amount === 0n || amount > locked) throw new Error(lock.isNFT ? "an NFT is released whole: amount must be its token id" : "amount must be above 0 and within what is locked");
  return unlockDigest({ ...d, id: lock.id, currentUnlockTime: lock.unlockTime, locked, to, amount, deadline });
}
