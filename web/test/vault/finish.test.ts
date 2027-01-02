import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeAbiParameters, encodeEventTopics, parseAbiParameters, type Hex } from "viem";
import { vaultAbi } from "../../lib/vault/abi.ts";
import { finishLock } from "../../lib/vault/finish.ts";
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
