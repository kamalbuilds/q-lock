import { parseEventLogs, type Address, type Hex, type PublicClient } from "viem";
import { readUntil } from "../rpc.ts";
import { vaultAbi } from "./abi.ts";
import { readLock, type LockInfo } from "./read.ts";

/** unknown: X Layer has not said yet. The lock may well exist, so nobody may be offered to lock again. */
export type Finish = { state: "locked"; lock: LockInfo } | { state: "failed" } | { state: "unknown" };

/** What became of a lock transaction that left the wallet. */
export async function finishLock(client: PublicClient, hash: Hex, vault: Address, wait = 1000): Promise<Finish> {
  try {
    const receipt = await readUntil(() => client.getTransactionReceipt({ hash }), undefined, wait);
    if (receipt.status !== "success") return { state: "failed" };
    const id = parseEventLogs({ abi: vaultAbi, eventName: "Locked", logs: receipt.logs })[0].args.id;
    return { state: "locked", lock: await readUntil(() => readLock(client, id, vault), undefined, wait) };
  } catch {
    return { state: "unknown" };
  }
}
