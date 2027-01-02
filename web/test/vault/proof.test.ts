import { test } from "node:test";
import assert from "node:assert/strict";
import { hexToBytes, keccak256, type Hex } from "viem";
import * as ml from "xlayer-pqc/ml-dsa";
import * as slh from "xlayer-pqc/slh-dsa";
import { ALICE, BOB, NFT, TOKEN, VAULT, clientWith, erc20State, installWorkerShim, nftState, rawRpc, revertName, seedVault, type SeedLock } from "./harness.ts";
import { vaultAbi } from "../../lib/vault/abi.ts";
import { extendDigest, lockDigest, SIGNED_FOR, unlockDigest, unlockDigestForLock } from "../../lib/vault/digest.ts";
import { openKeyFile, sealKeyFile } from "../../lib/vault/keyfile.ts";
import { assertKeysFitLock, createSeeds, publicKeys } from "../../lib/vault/keys.ts";
import { buildProof, verifyProof, type Proof } from "../../lib/vault/proof.ts";
import { readLock, readLockFee, signedUntil } from "../../lib/vault/read.ts";
import { extendCall, lockCall, unlockCall } from "../../lib/vault/calls.ts";

// Proofs built here are checked twice: by the live X Layer precompiles directly, and by the compiled vault from out/
// running on X Layer through eth_call with the vault code and storage placed at a fixed address.

const seeds = createSeeds();
const other = createSeeds();
const pk = publicKeys(seeds);
const mlHash = keccak256(pk.mlDsa);
const D = 1_000n;

const flip = (h: Hex, at: number): Hex => {
  const b = hexToBytes(h);
  b[at] ^= 1;
  return ("0x" + Buffer.from(b).toString("hex")) as Hex;
};

// the SDK takes (pk, sig, msg) for ML-DSA and (pk, msg, sig) for SLH-DSA
const live = async (scheme: "ml" | "slh", key: Hex, sig: Hex, msg: Hex) => {
  const [k, s, m] = [key, sig, msg].map((h) => hexToBytes(h));
  const sdk = scheme === "ml" ? ml : slh;
  const input = scheme === "ml" ? ml.encodeVerifyInput(k, s, m) : slh.encodeVerifyInput(k, m, s);
  const out = (await rawRpc("eth_call", [sdk.ethCallRequest(input), "latest"])) as Hex;
  return sdk.decodeOutput(hexToBytes(out));
};

const now = Number((await clientWith({}).getBlock()).timestamp);
const FUTURE = BigInt(now + 30 * 86_400);
const PAST = BigInt(now - 86_400);
/** a signature that still works, and one that ran out */
const SOON = BigInt(now) + SIGNED_FOR;
const GONE = BigInt(now - 60);

type Call = { address: `0x${string}`; abi: unknown; functionName: string; args: readonly unknown[] };
/** "ok" when the vault accepts the call, else the name of the error it reverts with. */
async function run(overrides: Parameters<typeof clientWith>[0], call: Call, account = ALICE) {
  try {
    await clientWith(overrides).simulateContract({ account, ...call } as never);
    return "ok";
  } catch (e) {
    return revertName(e) ?? `unnamed: ${(e as Error).message.slice(0, 200)}`;
  }
}

/** what a proof without the second key looked like */
const ONE_KEY = { slhDsaPk: `0x${"00".repeat(32)}`, slhDsaSig: "0x" } as const;
const funded = erc20State([[ALICE, 10n * D]], [[ALICE, VAULT, 10n * D]]);
const lockAt = (unlockTime: bigint, slhDsaPk: Hex) => lockDigest({ vault: VAULT, creator: ALICE, token: TOKEN, amount: D, unlockTime, mlDsaPkHash: mlHash, slhDsaPk, deadline: SOON });

test("both precompiles accept a built proof and refuse a changed one", async () => {
  const digest = lockAt(FUTURE, pk.slhDsa);
  const p = await buildProof(seeds, digest);
  assert.ok(verifyProof(p, digest));
  assert.equal(await live("ml", p.mlDsaPk, p.mlDsaSig, digest), true);
  assert.equal(await live("slh", p.slhDsaPk, p.slhDsaSig, digest), true);
  // the same signatures over another message, and a flipped signature byte
  const wrong = lockAt(FUTURE + 1n, pk.slhDsa);
  assert.equal(await live("ml", p.mlDsaPk, p.mlDsaSig, wrong), false);
  assert.equal(await live("slh", p.slhDsaPk, p.slhDsaSig, wrong), false);
  assert.equal(await live("ml", p.mlDsaPk, flip(p.mlDsaSig, 100), digest), false);
  assert.equal(await live("slh", p.slhDsaPk, flip(p.slhDsaSig, 3000), digest), false);
  assert.equal(verifyProof({ ...p, slhDsaSig: flip(p.slhDsaSig, 3000) }, digest), false);
});

test("the SLH-DSA worker produces the same kind of proof", async () => {
  const digest = lockAt(FUTURE, pk.slhDsa);
  const restore = installWorkerShim();
  const Shim = globalThis.Worker as unknown as new (u: URL) => unknown;
  let started = 0;
  (globalThis as unknown as { Worker: unknown }).Worker = class extends (Shim as new (u: URL) => object) {
    constructor(u: URL) { super(u); started++; }
  };
  try {
    const viaWorker = await buildProof(seeds, digest);
    assert.equal(started, 1, "SLH-DSA signing must run in the worker");
    assert.equal(await live("slh", viaWorker.slhDsaPk, viaWorker.slhDsaSig, digest), true);
    assert.equal(await live("ml", viaWorker.mlDsaPk, viaWorker.mlDsaSig, digest), true);
  } finally {
    restore();
  }
  assert.equal(typeof Worker, "undefined");
  await assert.rejects(buildProof(seeds, "0x1234"), /32 bytes/);
});

test("lock: the vault accepts the proofs and refuses altered ones", async () => {
  const dual = await buildProof(seeds, lockAt(FUTURE, pk.slhDsa));
  const call = (proof: Proof, o: Partial<{ amount: bigint; unlockTime: bigint; deadline: bigint }> = {}) => lockCall({ vault: VAULT, token: TOKEN, amount: o.amount ?? D, unlockTime: o.unlockTime ?? FUTURE, deadline: o.deadline ?? SOON, proof, fee: 0n });
  const o = { [VAULT]: seedVault([]), [TOKEN]: funded };

  assert.equal(await run(o, call(dual)), "ok");
  assert.equal(await run(o, call({ ...dual, mlDsaSig: flip(dual.mlDsaSig, 500) })), "BadMlDsaSignature");
  assert.equal(await run(o, call({ ...dual, slhDsaSig: flip(dual.slhDsaSig, 4000) })), "BadSlhDsaSignature");
  assert.equal(await run(o, call(dual, { amount: D + 1n })), "BadMlDsaSignature");
  assert.equal(await run(o, call(dual, { unlockTime: FUTURE + 1n })), "BadMlDsaSignature");
  assert.equal(await run(o, call(dual, { deadline: SOON + 1n })), "BadMlDsaSignature", "the deadline is signed");
  assert.equal(await run(o, call(dual, { deadline: GONE })), "Expired");
  const swapped = await buildProof({ ml: other.ml, slh: seeds.slh }, lockAt(FUTURE, pk.slhDsa));
  assert.equal(await run(o, call({ ...dual, mlDsaPk: swapped.mlDsaPk, mlDsaSig: swapped.mlDsaSig })), "BadMlDsaSignature", "another ML-DSA key cannot be slipped in beside ours");
  assert.equal(await run(o, call(dual), BOB), "BadMlDsaSignature", "a proof signed for ALICE cannot be used by another creator");

  assert.equal(await run(o, call({ ...dual, ...ONE_KEY })), "SlhDsaRequired");
});

test("lock: an NFT goes in by token id once approved", async () => {
  const digest = lockDigest({ vault: VAULT, creator: ALICE, token: NFT, amount: 4242n, unlockTime: FUTURE, mlDsaPkHash: mlHash, slhDsaPk: pk.slhDsa, deadline: SOON });
  const proof = await buildProof(seeds, digest);
  const call = lockCall({ vault: VAULT, token: NFT, amount: 4242n, unlockTime: FUTURE, deadline: SOON, proof, fee: 0n });
  assert.equal(await run({ [VAULT]: seedVault([]), [NFT]: nftState([[4242n, ALICE]], [[4242n, VAULT]]) }, call), "ok");
  // without the approval the position cannot be pulled, and without owning it the vault says NotAllowed
  assert.notEqual(await run({ [VAULT]: seedVault([]), [NFT]: nftState([[4242n, ALICE]]) }, call), "ok");
  assert.equal(await run({ [VAULT]: seedVault([]), [NFT]: nftState([[4242n, BOB]], [[4242n, VAULT]]) }, call), "NotAllowed");
});

test("lock: the fee must be exactly what the vault asks, in OKB", async () => {
  const FEE = 10n ** 15n;
  const proof = await buildProof(seeds, lockAt(FUTURE, pk.slhDsa));
  const o = { [VAULT]: seedVault([], FEE), [TOKEN]: funded, [ALICE]: { balance: "0x" + (10n ** 18n).toString(16) as Hex } };
  const lockWith = (fee: bigint) => lockCall({ vault: VAULT, token: TOKEN, amount: D, unlockTime: FUTURE, deadline: SOON, proof, fee });
  assert.equal(await run(o, lockWith(0n)), "WrongFee");
  assert.equal(await run(o, lockWith(FEE + 1n)), "WrongFee");
  assert.equal(await run(o, lockWith(FEE)), "ok");
  assert.equal(await readLockFee(clientWith(o), VAULT), FEE);
});

const sealed = (l: Partial<SeedLock> = {}): SeedLock => ({ token: TOKEN, unlockTime: FUTURE, creator: ALICE, amount: D, mlDsaPkHash: mlHash, slhDsaPk: pk.slhDsa, ...l });

test("extend: needs both signatures over the current and the new time", async () => {
  const NEW = FUTURE + 86_400n;
  const dig = (deadline = SOON) => extendDigest({ vault: VAULT, id: 0n, currentUnlockTime: FUTURE, newUnlockTime: NEW, locked: D, deadline });
  const proof = await buildProof(seeds, dig());
  const o = { [VAULT]: seedVault([sealed()]) };
  const call = (p: Proof, nt = NEW, deadline = SOON) => extendCall({ vault: VAULT, id: 0n, newUnlockTime: nt, deadline, proof: p });

  assert.equal(await run(o, call(proof), BOB), "ok", "anyone may submit the signed request");
  assert.equal(await run(o, call(proof, NEW + 1n)), "BadMlDsaSignature");
  assert.equal(await run(o, call({ ...proof, slhDsaSig: flip(proof.slhDsaSig, 5000) })), "BadSlhDsaSignature");
  assert.equal(await run(o, call({ ...proof, mlDsaSig: flip(proof.mlDsaSig, 9) })), "BadMlDsaSignature");
  assert.equal(await run(o, call(proof, NEW, SOON + 1n)), "BadMlDsaSignature", "the deadline is signed");
  assert.equal(await run(o, call(await buildProof(seeds, dig(GONE)), NEW, GONE)), "Expired");
  assert.equal(await run(o, call({ ...proof, ...ONE_KEY })), "WrongKey");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ amount: D - 1n })]) }, call(proof)), "BadMlDsaSignature", "stale after a release");
  assert.equal(await run(o, call({ ...proof, slhDsaPk: publicKeys(other).slhDsa })), "WrongKey");
  assert.equal(await run(o, call(proof, FUTURE)), "BadUnlockTime");
  // signed against another current time: stale after an earlier extension
  assert.equal(await run({ [VAULT]: seedVault([sealed({ unlockTime: FUTURE - 5n })]) }, call(proof)), "BadMlDsaSignature");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ released: true })]) }, call(proof)), "AlreadyReleased");
});

test("unlock: partial and full release, and every way to misuse a signature", async () => {
  const lockedD = 1_000n;
  const seeded = (amount = lockedD) => ({ [VAULT]: seedVault([sealed({ unlockTime: PAST, amount }), sealed({ unlockTime: PAST, amount, slhDsaPk: publicKeys(other).slhDsa })]), [TOKEN]: erc20State([[VAULT, 2n * lockedD]]) });
  const dig = (id: bigint, to: `0x${string}`, amount: bigint, deadline = SOON) => unlockDigest({ vault: VAULT, id, currentUnlockTime: PAST, locked: lockedD, to, amount, deadline });
  const call = (id: bigint, to: `0x${string}`, amount: bigint, proof: Proof, deadline = SOON) => unlockCall({ vault: VAULT, id, to, amount, deadline, proof });

  const part = await buildProof(seeds, dig(0n, BOB, 400n));
  assert.equal(await run(seeded(), call(0n, BOB, 400n, part)), "ok", "partial release");
  assert.equal(await run(seeded(), call(0n, BOB, 400n, part, SOON + 1n)), "BadMlDsaSignature", "the deadline is signed");
  assert.equal(await run(seeded(), call(0n, BOB, 400n, await buildProof(seeds, dig(0n, BOB, 400n, GONE)), GONE)), "Expired");
  assert.equal(await run(seeded(), call(0n, BOB, lockedD, part)), "BadMlDsaSignature", "amount is signed");
  assert.equal(await run(seeded(), call(0n, ALICE, 400n, part)), "BadMlDsaSignature", "recipient is signed");
  assert.equal(await run(seeded(), call(0n, BOB, lockedD + 1n, part)), "BadAmount");
  assert.equal(await run(seeded(), call(0n, BOB, 0n, part)), "BadAmount");
  assert.equal(await run(seeded(), call(0n, "0x0000000000000000000000000000000000000000", 400n, part)), "BadRecipient");
  assert.equal(await run(seeded(), call(0n, VAULT, 400n, part)), "BadRecipient");
  assert.equal(await run(seeded(lockedD - 400n), call(0n, BOB, 400n, part)), "BadMlDsaSignature", "after the release the same proof is dead: the balance it signed is gone");
  assert.equal(await run(seeded(), call(0n, BOB, 400n, { ...part, slhDsaSig: flip(part.slhDsaSig, 7000) })), "BadSlhDsaSignature");
  assert.equal(await run(seeded(), call(1n, BOB, 400n, part)), "WrongKey", "a lock with another second key");

  const whole = await buildProof(seeds, dig(0n, BOB, lockedD));
  assert.equal(await run(seeded(), call(0n, BOB, lockedD, whole)), "ok", "full release");
  assert.equal(await run(seeded(), call(0n, BOB, lockedD, { ...whole, ...ONE_KEY })), "WrongKey", "a proof with one key");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ unlockTime: FUTURE })]) }, call(0n, BOB, 400n, part)), "NotUnlockedYet");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ unlockTime: 2n ** 64n - 1n })]) }, call(0n, BOB, 400n, part)), "NotUnlockedYet");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ unlockTime: PAST, released: true })]) }, call(0n, BOB, 400n, part)), "AlreadyReleased");
  // another key file cannot open this lock
  assert.equal(await run(seeded(), call(0n, BOB, 400n, await buildProof(other, dig(0n, BOB, 400n)))), "WrongKey");
});

test("whole path: read the lock, check the key file fits, show-and-sign the digest, build in the worker, submit", async () => {
  const restore = installWorkerShim();
  try {
    const o = { [VAULT]: seedVault([sealed({ unlockTime: PAST })]), [TOKEN]: erc20State([[VAULT, D]]) };
    const client = clientWith(o);
    const lock = await readLock(client, 0n, VAULT);
    assert.equal(lock.id, 0n);
    assert.equal(lock.isNFT, false);
    assert.equal(lock.lockedAtBlock, 0n);
    assert.doesNotThrow(() => assertKeysFitLock(pk, lock));
    assert.throws(() => assertKeysFitLock(publicKeys(other), lock), /not the one that created/);
    const deadline = await signedUntil(client);
    assert.ok(deadline >= BigInt(now) + 1800n && deadline < BigInt(now) + 2400n);
    const digest = unlockDigestForLock(lock, BOB, 250n, deadline, { vault: VAULT });
    assert.equal(digest, await client.readContract({ address: VAULT, abi: vaultAbi, functionName: "unlockDigest", args: [0n, BOB, 250n, deadline] }));
    const proof = await buildProof(seeds, digest);
    assert.equal(await run(o, unlockCall({ vault: VAULT, id: 0n, to: BOB, amount: 250n, deadline, proof })), "ok");
  } finally {
    restore();
  }
});

test("a key file made before the vault exists makes and opens a lock once it does", async () => {
  // made the way the wizard does it, while no vault address is set anywhere
  const had = process.env.NEXT_PUBLIC_VAULT_ADDRESS;
  delete process.env.NEXT_PUBLIC_VAULT_ADDRESS;
  const text = JSON.stringify(await sealKeyFile(createSeeds(), "correct horse battery"));
  assert.ok(!text.toLowerCase().includes(VAULT.slice(2).toLowerCase()));
  if (had) process.env.NEXT_PUBLIC_VAULT_ADDRESS = had;

  // later: the vault has an address, and only the file and its passphrase are left
  const later = await openKeyFile(text, "correct horse battery");
  const keys = publicKeys(later);
  const proof = await buildProof(later, lockDigest({ vault: VAULT, creator: ALICE, token: TOKEN, amount: D, unlockTime: FUTURE, mlDsaPkHash: keccak256(keys.mlDsa), slhDsaPk: keys.slhDsa, deadline: SOON }));
  assert.equal(await run({ [VAULT]: seedVault([]), [TOKEN]: funded }, lockCall({ vault: VAULT, token: TOKEN, amount: D, unlockTime: FUTURE, deadline: SOON, proof, fee: 0n })), "ok");

  const past = 1_700_000_000n;
  const held = { [VAULT]: seedVault([{ token: TOKEN, unlockTime: past, creator: ALICE, amount: D, mlDsaPkHash: keccak256(keys.mlDsa), slhDsaPk: keys.slhDsa }]), [TOKEN]: erc20State([[VAULT, D]]) };
  const out = await buildProof(later, unlockDigest({ vault: VAULT, id: 0n, currentUnlockTime: past, locked: D, to: BOB, amount: D, deadline: SOON }));
  assert.equal(await run(held, unlockCall({ vault: VAULT, id: 0n, to: BOB, amount: D, deadline: SOON, proof: out }), BOB), "ok");
});
