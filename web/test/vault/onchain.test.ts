import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, encodeFunctionData, http, keccak256 } from "viem";
import { xLayer } from "viem/chains";
import { ALICE, BOB, rawRpc, TOKEN, VAULT } from "./harness.ts";
import { lockCall, unlockCall } from "../../lib/vault/calls.ts";
import { lockDigest } from "../../lib/vault/digest.ts";
import { createSeeds, publicKeys } from "../../lib/vault/keys.ts";
import { askChain, callBody, sampleBoth, sampleSigned, signedLock } from "../../lib/vault/onchain.ts";
import { buildProof } from "../../lib/vault/proof.ts";

const seeds = createSeeds();
const keys = publicKeys(seeds);
const terms = { vault: VAULT, token: TOKEN, amount: 5n, unlockTime: 1_900_000_000n, deadline: 1_899_999_999n };
const proof = await buildProof(seeds, lockDigest({ ...terms, creator: ALICE, mlDsaPkHash: keccak256(keys.mlDsa), slhDsaPk: keys.slhDsa }));
const input = encodeFunctionData(lockCall({ ...terms, proof, fee: 0n }));
const lock = { mlDsaPkHash: keccak256(keys.mlDsa), creator: ALICE };

test("the key and signature read from a lock's transaction pass the live mainnet precompile, and one changed bit fails it", async () => {
  const s = signedLock(input, lock, VAULT)!;
  assert.equal(s.publicKey, keys.mlDsa);
  const client = createPublicClient({ chain: xLayer, transport: http(process.env.XLAYER_RPC_URL || undefined) });
  const { block, ...said } = await askChain(client, s);
  assert.ok(block > 80_000_000n);
  assert.deepEqual(said, { ml: true, slh: true, changed: false });
  // the same bytes read as somebody else's lock are not that person's signature
  const wrong = await askChain(client, signedLock(input, { ...lock, creator: BOB }, VAULT)!);
  assert.deepEqual([wrong.ml, wrong.slh], [false, false]);
  const sample = await askChain(client, sampleSigned());
  assert.deepEqual([sample.ml, sample.slh, sample.changed], [true, null, false]);
});

test("a key that is not the one the vault stored is never shown", () => {
  assert.equal(signedLock(input, { ...lock, mlDsaPkHash: keccak256("0x01") }, VAULT), null);
  assert.equal(signedLock(encodeFunctionData(unlockCall({ vault: VAULT, id: 0n, to: BOB, amount: 5n, deadline: 9n, proof })), lock, VAULT), null);
  assert.equal(signedLock("0x12345678", lock, VAULT), null);
});

test("the sample runs both checks, and the call it offers to copy is the one that says valid", async () => {
  const both = await sampleBoth();
  const client = createPublicClient({ chain: xLayer, transport: http(process.env.XLAYER_RPC_URL || undefined) });
  const { block: _block, ...said } = await askChain(client, both);
  assert.deepEqual(said, { ml: true, slh: true, changed: false });
  const { method, params } = JSON.parse(callBody(both));
  assert.equal(BigInt((await rawRpc(method, params)) as string), 1n);
});
