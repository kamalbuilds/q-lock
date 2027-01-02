import type { Address, PublicClient } from "viem";
import { firstBlock } from "../../lib/launch.ts";
import { vaultAbi } from "../../lib/vault/abi.ts";
import { fmtDate } from "../components/format.ts";
import { isoOf, percentOf } from "../components/proof.ts";
import type { LockView } from "../components/vault-data";

export const checkedAt = (iso: string, block: number | bigint) => `Checked ${fmtDate(iso)}, block ${Number(block).toLocaleString("en-US")}`;

const day = (sec: bigint) => isoOf(sec).slice(0, 10);

/** Share of supply that opens on the day of `at`. Null when a lock that opens in steps is past its first, so the size of that step is not known here. */
export function opening(locks: Pick<LockView, "amount" | "unlockTime" | "permanent" | "pink">[], at: bigint, supply: bigint): number | null {
  let sum = 0n;
  for (const l of locks) {
    if (l.permanent || day(l.unlockTime) !== day(at)) continue;
    const s = l.pink?.schedule;
    if (!s || !("everySec" in s)) sum += l.amount;
    else if (s.opens === l.unlockTime) sum += (l.amount * BigInt(s.firstBps)) / 10_000n;
    else return null;
  }
  return percentOf(sum, supply);
}

/**
 * When a released lock was emptied, in unix seconds. The vault keeps no such date and X Layer's RPC takes at most 100 blocks
 * of logs, so the block where the lock turns released is found by asking the lock itself at older blocks.
 */
export async function releasedAt(client: PublicClient, vault: Address, lock: { id: bigint; lockedAtBlock: bigint; block: bigint }): Promise<bigint> {
  const released = async (blockNumber: bigint) =>
    blockNumber > lock.lockedAtBlock && (await client.readContract({ address: vault, abi: vaultAbi, functionName: "getLock", args: [lock.id], blockNumber })).released;
  return (await client.getBlock({ blockNumber: await firstBlock(released, lock.block) })).timestamp;
}
