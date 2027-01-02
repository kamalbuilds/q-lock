import { test } from "node:test";
import assert from "node:assert/strict";
import { hexToBytes, keccak256, type Hex } from "viem";
import * as ml from "xlayer-pqc/ml-dsa";
import * as slh from "xlayer-pqc/slh-dsa";
import { ALICE, BOB, NFT, TOKEN, VAULT, clientWith, erc20State, installWorkerShim, nftState, rawRpc, revertName, seedVault, type SeedLock } from "./harness.ts";
import { vaultAbi } from "../../lib/vault/abi.ts";
import { NO_SLH } from "../../lib/vault/config.ts";
import { extendDigest, lockDigest, unlockDigest, unlockDigestForLock } from "../../lib/vault/digest.ts";
import { openKeyFile, sealKeyFile } from "../../lib/vault/keyfile.ts";
import { assertKeysFitLock, createSeeds, publicKeys } from "../../lib/vault/keys.ts";
import { buildProof, verifyProof, type Proof } from "../../lib/vault/proof.ts";
import { readLock, readLockFee } from "../../lib/vault/read.ts";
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

const funded = erc20State([[ALICE, 10n * D]], [[ALICE, VAULT, 10n * D]]);
const lockAt = (unlockTime: bigint, slhDsaPk: Hex) => lockDigest({ vault: VAULT, creator: ALICE, token: TOKEN, amount: D, unlockTime, slhDsaPk });

test("both precompiles accept a built proof and refuse a changed one", async () => {
  const digest = lockAt(FUTURE, pk.slhDsa);
  const p = await buildProof(seeds, digest, { slh: true });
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

test("new locks default to both schemes, ML-only is a choice, and the SLH-DSA worker produces the same kind of proof", async () => {
  const digest = lockAt(FUTURE, pk.slhDsa);
  const mlOnly = await buildProof(seeds, lockAt(FUTURE, NO_SLH), { slh: false });
  assert.equal(mlOnly.slhDsaPk, NO_SLH);
  assert.equal(mlOnly.slhDsaSig, "0x");

  const restore = installWorkerShim();
  const Shim = globalThis.Worker as unknown as new (u: URL) => unknown;
  let started = 0;
  (globalThis as unknown as { Worker: unknown }).Worker = class extends (Shim as new (u: URL) => object) {
    constructor(u: URL) { super(u); started++; }
  };
  try {
    const viaWorker = await buildProof(seeds, digest, { slh: true });
    assert.equal(started, 1, "SLH-DSA signing must run in the worker");
    assert.equal(await live("slh", viaWorker.slhDsaPk, viaWorker.slhDsaSig, digest), true);
    assert.equal(await live("ml", viaWorker.mlDsaPk, viaWorker.mlDsaSig, digest), true);
  } finally {
    restore();
  }
  assert.equal(typeof Worker, "undefined");
  await assert.rejects(buildProof(seeds, "0x1234", { slh: true }), /32 bytes/);
});

test("lock: the vault accepts the proofs and refuses altered ones", async () => {
  const dual = await buildProof(seeds, lockAt(FUTURE, pk.slhDsa), { slh: true });
  const call = (proof: Proof, o: Partial<{ amount: bigint; unlockTime: bigint }> = {}) => lockCall({ vault: VAULT, token: TOKEN, amount: o.amount ?? D, unlockTime: o.unlockTime ?? FUTURE, proof, fee: 0n });
  const o = { [VAULT]: seedVault([]), [TOKEN]: funded };

  assert.equal(await run(o, call(dual)), "ok");
  assert.equal(await run(o, call({ ...dual, mlDsaSig: flip(dual.mlDsaSig, 500) })), "BadMlDsaSignature");
  assert.equal(await run(o, call({ ...dual, slhDsaSig: flip(dual.slhDsaSig, 4000) })), "BadSlhDsaSignature");
  assert.equal(await run(o, call(dual, { amount: D + 1n })), "BadMlDsaSignature");
  assert.equal(await run(o, call(dual, { unlockTime: FUTURE + 1n })), "BadMlDsaSignature");
  assert.equal(await run(o, call(dual), BOB), "BadMlDsaSignature", "a proof signed for ALICE cannot be used by another creator");

  const mlOnly = await buildProof(seeds, lockAt(FUTURE, NO_SLH), { slh: false });
  assert.equal(await run(o, call(mlOnly)), "ok");
  // a permanent lock without SLH-DSA is refused before any signature is checked
  assert.equal(await run(o, call(mlOnly, { unlockTime: 2n ** 64n - 1n })), "SlhDsaRequired");
});

test("lock: an NFT goes in by token id once approved", async () => {
  const digest = lockDigest({ vault: VAULT, creator: ALICE, token: NFT, amount: 4242n, unlockTime: FUTURE, slhDsaPk: pk.slhDsa });
  const proof = await buildProof(seeds, digest, { slh: true });
  const call = lockCall({ vault: VAULT, token: NFT, amount: 4242n, unlockTime: FUTURE, proof, fee: 0n });
  assert.equal(await run({ [VAULT]: seedVault([]), [NFT]: nftState([[4242n, ALICE]], [[4242n, VAULT]]) }, call), "ok");
  // without the approval the position cannot be pulled, and without owning it the vault says NotAllowed
  assert.notEqual(await run({ [VAULT]: seedVault([]), [NFT]: nftState([[4242n, ALICE]]) }, call), "ok");
  assert.equal(await run({ [VAULT]: seedVault([]), [NFT]: nftState([[4242n, BOB]], [[4242n, VAULT]]) }, call), "NotAllowed");
});

test("lock: the fee must be exactly what the vault asks, in OKB", async () => {
  const FEE = 10n ** 15n;
  const proof = await buildProof(seeds, lockAt(FUTURE, NO_SLH), { slh: false });
  const o = { [VAULT]: seedVault([], FEE), [TOKEN]: funded, [ALICE]: { balance: "0x" + (10n ** 18n).toString(16) as Hex } };
  const lockWith = (fee: bigint) => lockCall({ vault: VAULT, token: TOKEN, amount: D, unlockTime: FUTURE, proof, fee });
  assert.equal(await run(o, lockWith(0n)), "WrongFee");
  assert.equal(await run(o, lockWith(FEE + 1n)), "WrongFee");
  assert.equal(await run(o, lockWith(FEE)), "ok");
  assert.equal(await readLockFee(clientWith(o), VAULT), FEE);
});

const sealed = (l: Partial<SeedLock> = {}): SeedLock => ({ token: TOKEN, unlockTime: FUTURE, creator: ALICE, amount: D, mlDsaPkHash: mlHash, slhDsaPk: pk.slhDsa, ...l });

test("extend: needs both signatures over the current and the new time", async () => {
  const NEW = FUTURE + 86_400n;
  const dig = (cur = FUTURE, nt = NEW) => extendDigest({ vault: VAULT, id: 0n, currentUnlockTime: cur, newUnlockTime: nt, slhDsaPk: pk.slhDsa });
  const proof = await buildProof(seeds, dig(), { slh: true });
  const o = { [VAULT]: seedVault([sealed()]) };
  const call = (p: Proof, nt = NEW) => extendCall({ vault: VAULT, id: 0n, newUnlockTime: nt, proof: p });

  assert.equal(await run(o, call(proof), BOB), "ok", "anyone may submit the signed request");
  assert.equal(await run(o, call(proof, NEW + 1n)), "BadMlDsaSignature");
  assert.equal(await run(o, call({ ...proof, slhDsaSig: flip(proof.slhDsaSig, 5000) })), "BadSlhDsaSignature");
  assert.equal(await run(o, call({ ...proof, mlDsaSig: flip(proof.mlDsaSig, 9) })), "BadMlDsaSignature");
  const mlOnly = await buildProof(seeds, dig(), { slh: false });
  assert.equal(await run(o, call(mlOnly)), "SlhDsaRequired");
  assert.equal(await run(o, call({ ...proof, slhDsaPk: publicKeys(other).slhDsa })), "WrongKey");
  assert.equal(await run(o, call(proof, FUTURE)), "BadUnlockTime");
  // signed against another current time: stale after an earlier extension
  assert.equal(await run({ [VAULT]: seedVault([sealed({ unlockTime: FUTURE - 5n })]) }, call(proof)), "BadMlDsaSignature");
  // a lock that started with ML-DSA only gains the SLH-DSA key it is extended with
  assert.equal(await run({ [VAULT]: seedVault([sealed({ slhDsaPk: NO_SLH })]) }, call(proof)), "ok");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ released: true })]) }, call(proof)), "AlreadyReleased");
});

test("unlock: partial and full release, and every way to misuse a signature", async () => {
  const lockedD = 1_000n;
  const seeded = (amount = lockedD) => ({ [VAULT]: seedVault([sealed({ unlockTime: PAST, amount }), sealed({ unlockTime: PAST, amount, slhDsaPk: NO_SLH })]), [TOKEN]: erc20State([[VAULT, 2n * lockedD]]) });
  const dig = (id: bigint, to: `0x${string}`, amount: bigint, locked = lockedD) => unlockDigest({ vault: VAULT, id, currentUnlockTime: PAST, locked, to, amount });
  const call = (id: bigint, to: `0x${string}`, amount: bigint, proof: Proof) => unlockCall({ vault: VAULT, id, to, amount, proof });

  const part = await buildProof(seeds, dig(0n, BOB, 400n), { slh: true });
  assert.equal(await run(seeded(), call(0n, BOB, 400n, part)), "ok", "partial release of a dual lock");
  assert.equal(await run(seeded(), call(0n, BOB, lockedD, part)), "BadMlDsaSignature", "amount is signed");
  assert.equal(await run(seeded(), call(0n, ALICE, 400n, part)), "BadMlDsaSignature", "recipient is signed");
  assert.equal(await run(seeded(), call(0n, BOB, lockedD + 1n, part)), "BadAmount");
  assert.equal(await run(seeded(), call(0n, BOB, 0n, part)), "BadAmount");
  assert.equal(await run(seeded(), call(0n, "0x0000000000000000000000000000000000000000", 400n, part)), "BadRecipient");
  assert.equal(await run(seeded(), call(0n, VAULT, 400n, part)), "BadRecipient");
  assert.equal(await run(seeded(lockedD - 400n), call(0n, BOB, 400n, part)), "BadMlDsaSignature", "after the release the same proof is dead: the balance it signed is gone");
  assert.equal(await run(seeded(), call(0n, BOB, 400n, { ...part, slhDsaSig: flip(part.slhDsaSig, 7000) })), "BadSlhDsaSignature");
  assert.equal(await run(seeded(), call(1n, BOB, 400n, part)), "WrongKey", "a dual proof on an ML-only lock");

  const whole = await buildProof(seeds, dig(1n, BOB, lockedD), { slh: false });
  assert.equal(await run(seeded(), call(1n, BOB, lockedD, whole)), "ok", "full release of an ML-only lock");
  assert.equal(await run(seeded(), call(0n, BOB, lockedD, whole)), "WrongKey", "an ML-only proof on a dual lock");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ unlockTime: FUTURE })]) }, call(0n, BOB, 400n, part)), "NotUnlockedYet");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ unlockTime: 2n ** 64n - 1n })]) }, call(0n, BOB, 400n, part)), "NotUnlockedYet");
  assert.equal(await run({ [VAULT]: seedVault([sealed({ unlockTime: PAST, released: true })]) }, call(0n, BOB, 400n, part)), "AlreadyReleased");
  // another key file cannot open this lock
  assert.equal(await run(seeded(), call(0n, BOB, 400n, await buildProof(other, dig(0n, BOB, 400n), { slh: true }))), "WrongKey");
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
    assert.deepEqual(assertKeysFitLock(pk, lock), { dual: true });
    assert.throws(() => assertKeysFitLock(publicKeys(other), lock), /not the one that created/);
    const digest = unlockDigestForLock(lock, BOB, 250n, { vault: VAULT });
    assert.equal(digest, await client.readContract({ address: VAULT, abi: vaultAbi, functionName: "unlockDigest", args: [0n, BOB, 250n] }));
    const proof = await buildProof(seeds, digest, { slh: true });
    assert.equal(await run(o, unlockCall({ vault: VAULT, id: 0n, to: BOB, amount: 250n, proof })), "ok");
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
  const proof = await buildProof(later, lockDigest({ vault: VAULT, creator: ALICE, token: TOKEN, amount: D, unlockTime: FUTURE, slhDsaPk: keys.slhDsa }), { slh: true });
  assert.equal(await run({ [VAULT]: seedVault([]), [TOKEN]: funded }, lockCall({ vault: VAULT, token: TOKEN, amount: D, unlockTime: FUTURE, proof, fee: 0n })), "ok");

  const past = 1_700_000_000n;
  const held = { [VAULT]: seedVault([{ token: TOKEN, unlockTime: past, creator: ALICE, amount: D, mlDsaPkHash: keccak256(keys.mlDsa), slhDsaPk: keys.slhDsa }]), [TOKEN]: erc20State([[VAULT, D]]) };
  const out = await buildProof(later, unlockDigest({ vault: VAULT, id: 0n, currentUnlockTime: past, locked: D, to: BOB, amount: D }), { slh: true });
  assert.equal(await run(held, unlockCall({ vault: VAULT, id: 0n, to: BOB, amount: D, proof: out }), BOB), "ok");
});
