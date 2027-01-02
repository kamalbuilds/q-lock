import { decodeFunctionData, keccak256, type Address, type Hex, type PublicClient } from "viem";
import { vaultAbi } from "./abi.ts";
import { lockDigest } from "./digest.ts";

/** X Layer's native ML-DSA-65 check. Takes key, signature and message in a row and returns 1 when the signature is valid. */
export const ML_DSA_PRECOMPILE: Address = "0x786c617965720000000000000000000000000100";

/** What the developer signed to make a lock, as it sits in the lock's own transaction. */
export type SignedLock = { publicKey: Hex; signature: Hex; digest: Hex };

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
  return { publicKey: proof.mlDsaPk, signature: proof.mlDsaSig, digest: lockDigest({ vault, creator: lock.creator, token, amount, unlockTime, slhDsaPk: proof.slhDsaPk }) };
}

/** The signature with one bit flipped. */
export const tampered = (sig: Hex): Hex => `0x${(Number.parseInt(sig.slice(2, 4), 16) ^ 1).toString(16).padStart(2, "0")}${sig.slice(4)}`;

/** Asks the chain itself whether the signature fits the key. */
export async function askPrecompile(client: Pick<PublicClient, "call">, s: SignedLock): Promise<boolean> {
  const { data } = await client.call({ to: ML_DSA_PRECOMPILE, data: `0x${s.publicKey.slice(2)}${s.signature.slice(2)}${s.digest.slice(2)}` });
  if (data?.length !== 66) throw new Error("The precompile gave no answer.");
  return BigInt(data) === 1n;
}
