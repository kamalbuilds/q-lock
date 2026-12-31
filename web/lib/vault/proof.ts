import { bytesToHex, hexToBytes, type Hex } from "viem";
import * as ml from "xlayer-pqc/ml-dsa";
import * as slh from "xlayer-pqc/slh-dsa";
import { NO_SLH } from "./config.ts";
import { signMl, signSlh } from "./sign.ts";
import { publicKeys, type Seeds } from "./keys.ts";

/** The vault's Proof struct. Without SLH-DSA, slhDsaPk is all zero and slhDsaSig is empty. */
export type Proof = { mlDsaPk: Hex; mlDsaSig: Hex; slhDsaPk: Hex; slhDsaSig: Hex };

function slhSignature(seed: Uint8Array, digest: Uint8Array): Promise<Uint8Array> {
  // Node (tests, scripts) has no Web Worker and nothing to freeze.
  if (typeof Worker === "undefined") return Promise.resolve(signSlh(seed, digest));
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./slh.worker.ts", import.meta.url), { type: "module" });
    const done = (f: () => void) => (w.terminate(), f());
    w.onmessage = ({ data }) => done(() => (data.sig ? resolve(data.sig) : reject(new Error(data.error ?? "signing failed"))));
    w.onerror = (e) => done(() => reject(new Error(e.message || "signing worker failed")));
    w.postMessage({ seed: seed.slice(), digest });
  });
}

/**
 * Signs a digest the app computed itself. New locks pass slh: true (both schemes). Unlock and extend must match the lock:
 * slh is true when the lock holds an SLH-DSA key, and always true for extend. Verifies both signatures before returning.
 */
export async function buildProof(seeds: Seeds, digest: Hex, opts: { slh: boolean }): Promise<Proof> {
  const d = hexToBytes(digest);
  if (d.length !== 32) throw new Error("digest must be 32 bytes");
  const pk = publicKeys(seeds);
  const proof: Proof = { mlDsaPk: pk.mlDsa, mlDsaSig: bytesToHex(signMl(seeds.ml, d)), slhDsaPk: NO_SLH, slhDsaSig: "0x" };
  if (opts.slh) {
    proof.slhDsaPk = pk.slhDsa;
    proof.slhDsaSig = bytesToHex(await slhSignature(seeds.slh, d));
  }
  if (!verifyProof(proof, digest)) throw new Error("built proof does not verify, not returning it");
  return proof;
}

/** Same check the precompiles run, locally. */
export function verifyProof(proof: Proof, digest: Hex): boolean {
  const d = hexToBytes(digest);
  if (!ml.verify(hexToBytes(proof.mlDsaPk), d, hexToBytes(proof.mlDsaSig))) return false;
  return proof.slhDsaPk === NO_SLH || slh.verify(hexToBytes(proof.slhDsaPk), d, hexToBytes(proof.slhDsaSig));
}
