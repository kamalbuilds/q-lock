import { bytesToHex, keccak256, type Hex } from "viem";
import * as ml from "xlayer-pqc/ml-dsa";
import * as slh from "xlayer-pqc/slh-dsa";
import { NO_SLH } from "./config.ts";

/** The only secret. Keys are rebuilt from these when needed and never stored expanded. */
export type Seeds = { ml: Uint8Array; slh: Uint8Array };
export type PublicKeys = { mlDsa: Hex; slhDsa: Hex };

export const createSeeds = (): Seeds => ({
  ml: crypto.getRandomValues(new Uint8Array(ml.SEED_LEN)),
  slh: crypto.getRandomValues(new Uint8Array(slh.SEED_LEN)),
});

export function publicKeys(seeds: Seeds): PublicKeys {
  const m = ml.keygenFromSeed(seeds.ml);
  const s = slh.keygenFromSeed(seeds.slh);
  m.secretKey.fill(0);
  s.secretKey.fill(0);
  return { mlDsa: bytesToHex(m.publicKey), slhDsa: bytesToHex(s.publicKey) };
}

/** Best effort: JS cannot promise the memory is gone. */
export const wipe = (seeds: Seeds) => (seeds.ml.fill(0), seeds.slh.fill(0));

/** What a lock stores of its keys. */
export type LockKeys = { mlDsaPkHash: Hex; slhDsaPk: Hex };

/**
 * Whether these keys can open the lock. A lock without an SLH-DSA key (all zero) needs the ML-DSA key only.
 * Returns whether the lock also needs an SLH-DSA signature; throws when the keys are not the lock's.
 */
export function assertKeysFitLock(keys: PublicKeys, lock: LockKeys): { dual: boolean } {
  if (keccak256(keys.mlDsa) !== lock.mlDsaPkHash) throw new Error("this key file is not the one that created this lock");
  const dual = lock.slhDsaPk !== NO_SLH;
  if (dual && lock.slhDsaPk.toLowerCase() !== keys.slhDsa.toLowerCase()) throw new Error("this key file has a different SLH-DSA key than the lock");
  return { dual };
}
