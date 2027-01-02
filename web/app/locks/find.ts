import { keccak256, type Hex } from "viem";
import { filePublicKeys, parseKeyFile } from "../../lib/vault/keyfile.ts";
import { diagnoseAddress } from "../components/address.ts";

/** What every key file name ends in, old names and new. */
export const keyEnding = (mlDsaPkHash: Hex) => `${mlDsaPkHash.slice(2, 10)}.json`;

export type Wanted = { id: bigint } | { coin: string } | { keyHash: Hex };

/** A lock number or a coin address as typed. Throws a sentence for the user. */
export function readQuery(text: string): Wanted {
  const t = text.trim();
  const n = /^(?:lock\s*)?#?\s*(\d{1,20})$/i.exec(t);
  if (n) return { id: BigInt(n[1]) };
  if (!t) throw new Error("Type a lock number or paste a coin address.");
  const a = diagnoseAddress(t);
  if (!a.ok) throw new Error(a.message);
  return { coin: a.address };
}

/** Only the public key a file carries in clear: no passphrase, and the secret stays sealed. */
export function readKeyText(text: string): Wanted {
  try {
    return { keyHash: keccak256(filePublicKeys(parseKeyFile(text)).mlDsa) };
  } catch (e) {
    const m = e instanceof Error ? e.message : "that file could not be read";
    throw new Error(`${m.charAt(0).toUpperCase()}${m.slice(1)}.`);
  }
}

export function matchLocks<T extends { id: bigint; token: string; mlDsaPkHash: Hex }>(locks: T[], w: Wanted): T[] {
  return locks.filter((l) => ("id" in w ? l.id === w.id : "coin" in w ? l.token.toLowerCase() === w.coin.toLowerCase() : l.mlDsaPkHash === w.keyHash));
}
