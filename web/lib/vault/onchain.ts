import { bytesToHex, decodeFunctionData, keccak256, type Address, type Hex, type PublicClient } from "viem";
import { keygenFromSeed } from "xlayer-pqc/ml-dsa";
import { vaultAbi } from "./abi.ts";
import { NO_SLH } from "./config.ts";
import { lockDigest } from "./digest.ts";
import type { Proof } from "./proof.ts";
import { signMl } from "./sign.ts";

/** X Layer's native ML-DSA-65 check. Takes key, signature and message in a row and returns 1 when the signature is valid. */
export const ML_DSA_PRECOMPILE: Address = "0x786c617965720000000000000000000000000100";

/** The same for SLH-DSA-SHA2-128s. Takes key, message and signature in a row. */
export const SLH_DSA_PRECOMPILE: Address = "0x786c617965720000000000000000000000000101";

/** A digest and what signed it: one ML-DSA-65 signature, and an SLH-DSA one when the lock has such a key. */
export type SignedLock = { publicKey: Hex; signature: Hex; digest: Hex; slh: { publicKey: Hex; signature: Hex } | null };

/**
 * The public key and signature inside a call to vault.lock. Null when the call is something else (a lock made through another
 * contract) or carries another key than the vault stored, so a page never shows a key that is not the lock's.
 */
export function signedLock(input: Hex, lock: { mlDsaPkHash: Hex; creator: Address }, vault: Address): SignedLock | null {
  let call;
  try {
    call = decodeFunctionData({ abi: vaultAbi, data: input });
  } catch {
    return null;
  }
  if (call.functionName !== "lock") return null;
  const [token, amount, unlockTime, proof] = call.args;
  if (keccak256(proof.mlDsaPk) !== lock.mlDsaPkHash) return null;
  return { publicKey: proof.mlDsaPk, signature: proof.mlDsaSig, digest: lockDigest({ vault, creator: lock.creator, token, amount, unlockTime, slhDsaPk: proof.slhDsaPk }), slh: slhOf(proof) };
}

export const slhOf = (p: Proof): SignedLock["slh"] => (p.slhDsaPk === NO_SLH ? null : { publicKey: p.slhDsaPk, signature: p.slhDsaSig });

/** A key nobody uses, made on the spot, and its signature over random bytes: shows the chain's check where there is no lock to check. */
export function sampleSigned(): SignedLock {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const digest = crypto.getRandomValues(new Uint8Array(32));
  const { publicKey, secretKey } = keygenFromSeed(seed);
  secretKey.fill(0);
  return { publicKey: bytesToHex(publicKey), signature: bytesToHex(signMl(seed, digest)), digest: bytesToHex(digest), slh: null };
}

/** The signature with one bit flipped. */
export const tampered = (sig: Hex): Hex => `0x${(Number.parseInt(sig.slice(2, 4), 16) ^ 1).toString(16).padStart(2, "0")}${sig.slice(4)}`;

const ask = async (client: Pick<PublicClient, "call">, to: Address, parts: Hex[], blockNumber: bigint) => {
  const { data } = await client.call({ to, data: `0x${parts.map((p) => p.slice(2)).join("")}`, blockNumber });
  if (data?.length !== 66) throw new Error("The precompile gave no answer.");
  return BigInt(data) === 1n;
};

/** What X Layer's own precompiles say at one block. changed is the ML-DSA-65 signature with one bit flipped: it must come back false. */
export type ChainAnswer = { block: bigint; ml: boolean; slh: boolean | null; changed: boolean };

export async function askChain(client: Pick<PublicClient, "call" | "getBlockNumber">, s: SignedLock): Promise<ChainAnswer> {
  const block = await client.getBlockNumber();
  const [ml, changed, slh] = await Promise.all([
    ask(client, ML_DSA_PRECOMPILE, [s.publicKey, s.signature, s.digest], block),
    ask(client, ML_DSA_PRECOMPILE, [s.publicKey, tampered(s.signature), s.digest], block),
    s.slh && ask(client, SLH_DSA_PRECOMPILE, [s.slh.publicKey, s.digest, s.slh.signature], block),
  ]);
  return { block, ml, changed, slh };
}
