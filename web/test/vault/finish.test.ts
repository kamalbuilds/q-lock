import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeAbiParameters, encodeEventTopics, parseAbiParameters, type Hex } from "viem";
import { vaultAbi } from "../../lib/vault/abi.ts";
import { finishByNonce, finishLock } from "../../lib/vault/finish.ts";
import { readLock } from "../../lib/vault/read.ts";
import { ALICE, clientWith, erc20State, seedVault, TOKEN, VAULT } from "./harness.ts";

const HASH: Hex = `0x${"ab".repeat(32)}`;
const log = {
  address: VAULT,
  topics: encodeEventTopics({ abi: vaultAbi, eventName: "Locked", args: { id: 0n, token: TOKEN, creator: ALICE } }),
  data: encodeAbiParameters(parseAbiParameters("uint256, uint64, bool, bytes32, bytes32"), [5n, 1_900_000_000n, false, HASH, HASH]),
};
const chain = clientWith({ [VAULT]: seedVault([{ token: TOKEN, unlockTime: 1_900_000_000n, creator: ALICE, amount: 5n }]), [TOKEN]: erc20State([[VAULT, 5n]]) });
const silent = () => Promise.reject(new Error("fetch failed"));

test("a lock that X Layer does not confirm is unknown, never an error that invites a second lock", async () => {
  assert.deepEqual(await finishLock({ ...chain, getTransactionReceipt: silent } as never, HASH, VAULT, 0), { state: "unknown" });
  // confirmed, and then the record cannot be read
  const half = { ...chain, getTransactionReceipt: async () => ({ status: "success", logs: [log] }), getBlockNumber: silent };
  assert.deepEqual(await finishLock(half as never, HASH, VAULT, 0), { state: "unknown" });
});

test("a mined lock is found, and a failed transaction is told apart from both", async () => {
  const end = await finishLock({ ...chain, getTransactionReceipt: async () => ({ status: "success", logs: [log] }) } as never, HASH, VAULT, 0);
  assert.ok(end.state === "locked" && end.lock.id === 0n && !end.lock.isNFT && end.lock.amount === 5n);
  assert.deepEqual(await finishLock({ ...chain, getTransactionReceipt: async () => ({ status: "reverted", logs: [] }) } as never, HASH, VAULT, 0), { state: "failed" });
});

test("an empty transaction a wallet sent to cancel the lock is no lock", async () => {
  assert.deepEqual(await finishLock({ ...chain, getTransactionReceipt: async () => ({ status: "success", logs: [] }) } as never, HASH, VAULT, 0), { state: "failed" });
});

test("a lock whose hash is gone is settled by its nonce: found when it was sped up, over when it was cancelled, open until then", async () => {
  const { lockedAtBlock, mlDsaPkHash } = await readLock(chain, 0n, VAULT);
  const o = { from: ALICE, nonce: 7, creator: ALICE, key: mlDsaPkHash, block: String(lockedAtBlock) };
  const at = (count: number | ((block?: bigint) => number)) => ({ ...chain, getTransactionCount: async ({ blockNumber }: { blockNumber?: bigint }) => (typeof count === "number" ? count : count(blockNumber)) }) as never;
  assert.deepEqual(await finishByNonce(at(7), o, VAULT), { state: "unknown" });
  const sped = await finishByNonce(at(8), o, VAULT);
  assert.ok(sped.state === "locked" && sped.lock.id === 0n);
  assert.deepEqual(await finishByNonce(at(8), { ...o, key: HASH }, VAULT), { state: "failed" });
  assert.deepEqual(await finishByNonce(at(8), { ...o, block: String(lockedAtBlock + 1n) }, VAULT), { state: "failed" }, "an older lock with the same key file is not this one");
  // the list of locks came from a node that is behind: too early to say
  assert.deepEqual(await finishByNonce(at((block) => (block === undefined ? 8 : 7)), { ...o, key: HASH }, VAULT), { state: "unknown" });
});
