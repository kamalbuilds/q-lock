import { bytesToHex, keccak256, type Hex } from "viem";
import * as ml from "xlayer-pqc/ml-dsa";
import * as slh from "xlayer-pqc/slh-dsa";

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

/** Throws when these keys cannot open the lock. */
export function assertKeysFitLock(keys: PublicKeys, lock: LockKeys) {
  if (keccak256(keys.mlDsa) !== lock.mlDsaPkHash) throw new Error("this key file is not the one that created this lock");
  if (lock.slhDsaPk.toLowerCase() !== keys.slhDsa.toLowerCase()) throw new Error("this key file has a different SLH-DSA key than the lock");
}
