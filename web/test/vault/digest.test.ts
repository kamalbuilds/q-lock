import { test } from "node:test";
import assert from "node:assert/strict";
import { getAddress, bytesToHex, type Address, type Hex } from "viem";
import { ALICE, BOB, NFT, TOKEN, VAULT, assertArtifactFresh, clientWith, seedVault, type SeedLock } from "./harness.ts";
import { vaultAbi } from "../../lib/vault/abi.ts";
import { CHAIN_ID, PERMANENT } from "../../lib/vault/config.ts";
import { extendDigest, lockDigest, unlockDigest, unlockDigestForLock } from "../../lib/vault/digest.ts";
import type { LockInfo } from "../../lib/vault/read.ts";

// Every digest is computed here and compared with PQLockVault's own function, running the compiled bytecode from out/ on
// X Layer through eth_call with the vault code placed at a fixed address.

const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const rndAddr = () => getAddress(bytesToHex(rnd(20)));
const rndWord = () => BigInt(bytesToHex(rnd(32)));
const rnd64 = () => BigInt(bytesToHex(rnd(8)));
const rndHex32 = () => bytesToHex(rnd(32));

const slh1 = rndHex32();
const stored: SeedLock[] = [
  { token: TOKEN, unlockTime: 1_900_000_000n, creator: ALICE, amount: 123_456_789_000_000_000_000n },
  { token: TOKEN, unlockTime: PERMANENT, creator: BOB, amount: 5n, slhDsaPk: slh1 },
  { token: NFT, unlockTime: 1_800_000_000n, creator: ALICE, amount: 4242n, isNFT: true },
  { token: TOKEN, unlockTime: 1n, creator: BOB, amount: 2n ** 255n },
];
const client = clientWith({ [VAULT]: seedVault(stored) });
const read = <F extends "lockDigest" | "extendDigest" | "unlockDigest">(functionName: F, args: readonly unknown[]) =>
  client.readContract({ address: VAULT, abi: vaultAbi, functionName, args } as never) as Promise<Hex>;

test("the vault under test is the one built from src, on chain 196", async () => {
  assertArtifactFresh();
  assert.equal(await client.getChainId(), CHAIN_ID);
});

test("lockDigest equals the contract's, fixed and random inputs", async () => {
  const cases = [
    { creator: ALICE, token: TOKEN, amount: 1n, unlockTime: 1_900_000_000n, mlDsaPkHash: slh1, slhDsaPk: `0x${"00".repeat(32)}` as Hex, deadline: 1n },
    { creator: BOB, token: NFT, amount: 4242n, unlockTime: PERMANENT, mlDsaPkHash: rndHex32(), slhDsaPk: slh1, deadline: 2n ** 64n - 1n },
    { creator: ALICE, token: TOKEN, amount: 2n ** 256n - 1n, unlockTime: 2n, mlDsaPkHash: rndHex32(), slhDsaPk: slh1, deadline: 0n },
    ...Array.from({ length: 8 }, () => ({ creator: rndAddr(), token: rndAddr(), amount: rndWord(), unlockTime: rnd64() % (PERMANENT - 1n) + 1n, mlDsaPkHash: rndHex32(), slhDsaPk: rndHex32(), deadline: rnd64() })),
  ];
  for (const c of cases) {
    const want = await read("lockDigest", [c.creator, c.token, c.amount, c.unlockTime, c.mlDsaPkHash, c.slhDsaPk, c.deadline]);
    assert.equal(lockDigest({ ...c, vault: VAULT }), want);
  }
});

test("extendDigest equals the contract's for each stored lock", async () => {
  for (const [id, l] of stored.entries()) {
    for (const nt of [l.unlockTime + 1n, l.unlockTime + 86_400n, rnd64()].filter((t) => t > l.unlockTime && t <= PERMANENT)) {
      const deadline = rnd64();
      const want = await read("extendDigest", [BigInt(id), nt, deadline]);
      assert.equal(extendDigest({ vault: VAULT, id: BigInt(id), currentUnlockTime: l.unlockTime, newUnlockTime: nt, locked: l.amount, deadline }), want);
    }
  }
});

test("unlockDigest equals the contract's, whole and partial", async () => {
  for (const [id, l] of stored.entries()) {
    for (const amount of [l.amount, l.amount > 1n ? l.amount / 3n : 1n, 1n]) {
      const to = rndAddr();
      const deadline = rnd64();
      const want = await read("unlockDigest", [BigInt(id), to, amount, deadline]);
      assert.equal(unlockDigest({ vault: VAULT, id: BigInt(id), currentUnlockTime: l.unlockTime, locked: l.amount, to, amount, deadline }), want);
    }
  }
});

test("the comparison can fail: changing any input moves the digest away from the contract's", async () => {
  const l = { creator: ALICE, token: TOKEN, amount: 1000n, unlockTime: 1_900_000_000n, mlDsaPkHash: rndHex32(), slhDsaPk: slh1, deadline: 1_899_999_999n };
  const want = await read("lockDigest", [l.creator, l.token, l.amount, l.unlockTime, l.mlDsaPkHash, l.slhDsaPk, l.deadline]);
  assert.equal(lockDigest({ ...l, vault: VAULT }), want);
  for (const bad of [{ creator: BOB }, { token: NFT }, { amount: 1001n }, { unlockTime: l.unlockTime + 1n }, { slhDsaPk: rndHex32() }, { mlDsaPkHash: rndHex32() }, { deadline: l.deadline + 1n }, { chainId: 1 }, { vault: ALICE }]) {
    assert.notEqual(lockDigest({ ...l, vault: VAULT, ...bad }), want, JSON.stringify(bad, (_, v) => (typeof v === "bigint" ? String(v) : v)));
  }
  const e = { id: 0n, currentUnlockTime: stored[0].unlockTime, newUnlockTime: stored[0].unlockTime + 10n, locked: stored[0].amount, deadline: 1_899_999_999n };
  const wantE = await read("extendDigest", [e.id, e.newUnlockTime, e.deadline]);
  for (const bad of [{ id: 3n }, { currentUnlockTime: e.currentUnlockTime + 1n }, { newUnlockTime: e.newUnlockTime + 1n }, { locked: e.locked - 1n }, { deadline: e.deadline + 1n }, { chainId: 1 }]) {
    assert.notEqual(extendDigest({ ...e, vault: VAULT, ...bad }), wantE);
  }
  const u = { id: 0n, currentUnlockTime: stored[0].unlockTime, locked: stored[0].amount, to: BOB as Address, amount: 7n, deadline: 1_900_000_100n };
  const wantU = await read("unlockDigest", [u.id, u.to, u.amount, u.deadline]);
  for (const bad of [{ id: 1n }, { currentUnlockTime: u.currentUnlockTime - 1n }, { locked: u.locked - 1n }, { to: ALICE }, { amount: 8n }, { deadline: u.deadline + 1n }, { chainId: 1 }]) {
    assert.notEqual(unlockDigest({ ...u, vault: VAULT, ...bad }), wantU);
  }
});

test("the three digests published with the contract", () => {
  const at = (b: string) => getAddress(`0x${b.repeat(20)}`);
  const vault = at("11"), slhDsaPk: Hex = `0x${"44".repeat(32)}`, now = { vault, id: 7n, currentUnlockTime: 1_800_000_000n, locked: 1000n, deadline: 1_799_999_999n };
  assert.equal(lockDigest({ vault, creator: at("22"), token: at("33"), amount: 1000n, unlockTime: 1_800_000_000n, mlDsaPkHash: `0x${"55".repeat(32)}`, slhDsaPk, deadline: now.deadline }), "0x7268bfae34efeaad16b86bee92c1278279013f16e786ea9b5b366feeb5dec07e");
  assert.equal(extendDigest({ ...now, newUnlockTime: 1_900_000_000n }), "0x51d8d45ee01abb510ffeefd5d8f8aac89e798fd5f800780530fefbb37d666246");
  assert.equal(unlockDigest({ ...now, to: at("22"), amount: 400n }), "0x1896af2599832d8dcf456583533ae03d8ebe7c67ff137e136682e416e67fcbef");
});

test("digests refuse inputs the vault would reject", () => {
  const base = { vault: VAULT, creator: ALICE, token: TOKEN, amount: 1n, mlDsaPkHash: slh1, deadline: 1n };
  assert.throws(() => extendDigest({ vault: VAULT, id: 0n, currentUnlockTime: 5n, newUnlockTime: 5n, locked: 1n, deadline: 1n }), /later/);
  assert.throws(() => lockDigest({ ...base, unlockTime: 2n ** 64n, slhDsaPk: slh1 }));
});

const erc20Info = (over: Partial<LockInfo> = {}) => ({ id: 3n, token: TOKEN, unlockTime: 1_900_000_000n, permanent: false, released: false, creator: ALICE, mlDsaPkHash: slh1, slhDsaPk: slh1, counted: true, block: 1n, isNFT: false, amount: 1000n, ...over }) as LockInfo;
const nftInfo = () => ({ ...erc20Info(), isNFT: true, tokenId: 4242n, newest: true, vaultOwns: true, amount: undefined }) as unknown as LockInfo;

test("unlockDigestForLock: partial ERC-20 release matches the contract, NFT leaves whole, bad releases refused", async () => {
  const lock = erc20Info({ id: 0n, unlockTime: stored[0].unlockTime, amount: stored[0].amount } as Partial<LockInfo>);
  const part = stored[0].amount / 4n;
  const T = 1_900_000_900n;
  assert.equal(unlockDigestForLock(lock, BOB, part, T, { vault: VAULT }), await read("unlockDigest", [0n, BOB, part, T]));
  assert.equal(unlockDigestForLock(lock, BOB, stored[0].amount, T, { vault: VAULT }), await read("unlockDigest", [0n, BOB, stored[0].amount, T]));
  assert.throws(() => unlockDigestForLock(lock, BOB, 0n, T, { vault: VAULT }), /above 0/);
  assert.throws(() => unlockDigestForLock(lock, BOB, stored[0].amount + 1n, T, { vault: VAULT }), /within what is locked/);
  assert.throws(() => unlockDigestForLock(lock, VAULT, 1n, T, { vault: VAULT }), /bad recipient/);
  assert.throws(() => unlockDigestForLock(lock, "0x0000000000000000000000000000000000000000", 1n, T, { vault: VAULT }), /bad recipient/);
  assert.throws(() => unlockDigestForLock({ ...lock, released: true }, BOB, 1n, T, { vault: VAULT }), /already released/);

  const nft = { ...nftInfo(), id: 2n, unlockTime: stored[2].unlockTime } as LockInfo;
  assert.equal(unlockDigestForLock(nft, BOB, 4242n, T, { vault: VAULT }), await read("unlockDigest", [2n, BOB, 4242n, T]));
  assert.throws(() => unlockDigestForLock(nft, BOB, 1n, T, { vault: VAULT }), /whole/);
});
