import { bytesToHex, hexToBytes, type Hex } from "viem";
import * as ml from "xlayer-pqc/ml-dsa";
import * as slh from "xlayer-pqc/slh-dsa";
import { signMl, signSlh } from "./sign.ts";
import { publicKeys, type Seeds } from "./keys.ts";

/** The vault's Proof struct: every lock needs both keys. */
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

/** Signs a digest the app computed itself with both keys, and verifies both signatures before returning. */
export async function buildProof(seeds: Seeds, digest: Hex): Promise<Proof> {
  const d = hexToBytes(digest);
  if (d.length !== 32) throw new Error("digest must be 32 bytes");
  const pk = publicKeys(seeds);
  const proof: Proof = { mlDsaPk: pk.mlDsa, mlDsaSig: bytesToHex(signMl(seeds.ml, d)), slhDsaPk: pk.slhDsa, slhDsaSig: bytesToHex(await slhSignature(seeds.slh, d)) };
  if (!verifyProof(proof, digest)) throw new Error("built proof does not verify, not returning it");
  return proof;
}

/** Same check the precompiles run, locally. */
export function verifyProof(proof: Proof, digest: Hex): boolean {
  const d = hexToBytes(digest);
  return ml.verify(hexToBytes(proof.mlDsaPk), d, hexToBytes(proof.mlDsaSig)) && slh.verify(hexToBytes(proof.slhDsaPk), d, hexToBytes(proof.slhDsaSig));
}
