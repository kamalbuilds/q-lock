import { parseEventLogs, type Address, type Hex, type PublicClient } from "viem";
import { readUntil } from "../rpc.ts";
import { vaultAbi } from "./abi.ts";
import { readAllLocks, readLock, type LockInfo } from "./read.ts";

/** unknown: X Layer has not said yet. The lock may well exist, so nobody may be offered to lock again. */
export type Finish = { state: "locked"; lock: LockInfo } | { state: "failed" } | { state: "unknown" };

/** What became of a lock transaction that left the wallet. */
export async function finishLock(client: PublicClient, hash: Hex, vault: Address, wait = 1000): Promise<Finish> {
  try {
    const receipt = await readUntil(() => client.getTransactionReceipt({ hash }), undefined, wait);
    if (receipt.status !== "success") return { state: "failed" };
    // a wallet that cancels sends an empty transaction in its place: mined, and no lock in it
    const made = parseEventLogs({ abi: vaultAbi, eventName: "Locked", logs: receipt.logs })[0];
    if (!made) return { state: "failed" };
    const { id } = made.args;
    return { state: "locked", lock: await readUntil(() => readLock(client, id, vault), undefined, wait) };
  } catch {
    return { state: "unknown" };
  }
}

/** How to recognise a lock once its own hash is gone. from and nonce are the transaction's, block is one from before it was sent. */
export type Origin = { from: Address; nonce: number; creator: Address; key: Hex; block: string };

/**
 * What became of a lock whose hash never got a receipt because the wallet sped it up or cancelled it. Its place in the sender's
 * line is taken once the count passes its nonce, and then the vault either has the lock or never will. Both are read at one
 * block: a count from a newer block than the list would call a lock that was just made a failure.
 */
export async function finishByNonce(client: PublicClient, o: Origin, vault: Address): Promise<Finish> {
  try {
    if ((await client.getTransactionCount({ address: o.from })) <= o.nonce) return { state: "unknown" };
    const { locks, block } = await readAllLocks(client, { vault });
    if ((await client.getTransactionCount({ address: o.from, blockNumber: block })) <= o.nonce) return { state: "unknown" };
    const lock = locks.find((l) => l.creator.toLowerCase() === o.creator.toLowerCase() && l.mlDsaPkHash === o.key && l.lockedAtBlock >= BigInt(o.block));
    return lock ? { state: "locked", lock } : { state: "failed" };
  } catch {
    return { state: "unknown" };
  }
}
