import { getAddress, parseAbi, type Address } from "viem";
import { client } from "./scan.ts";

/** PinkLock on X Layer: the locker many launches use today. Its locks open with the lock owner's wallet key. */
export const PINKLOCK: Address = getAddress("0xdd6e31a046b828cbbafb939c2a394629aff8bbdc");
/** record ids start here */
const FIRST_ID = 1_000_000n;

const abi = parseAbi([
  "function getTotalLockCount() view returns (uint256)",
  "struct L { uint256 id; address token; address owner; uint256 amount; uint256 lockDate; uint256 tgeDate; uint256 tgeBps; uint256 cycle; uint256 cycleBps; uint256 unlockedAmount; string description; }",
  "function getLockById(uint256) view returns (L)",
  "function totalLockCountForToken(address) view returns (uint256)",
  "function getLocksForToken(address token, uint256 start, uint256 end) view returns (L[])",
]);

export type PinkRecord = {
  id: bigint;
  token: Address;
  owner: Address;
  amount: bigint;
  lockDate: bigint;
  /** first opening: for a plain lock the only one */
  tgeDate: bigint;
  tgeBps: bigint;
  /** seconds between releases after tgeDate, 0 for a plain lock */
  cycle: bigint;
  cycleBps: bigint;
  /** already withdrawn */
  unlockedAmount: bigint;
};

export type PinkSnapshot = { block: bigint; total: number; records: PinkRecord[]; failed: number };

const TTL_MS = 10 * 60_000;
let cache: { at: number; snap: Promise<PinkSnapshot> } | undefined;

async function read(): Promise<PinkSnapshot> {
  const block = await client.getBlockNumber();
  const total = Number(await client.readContract({ address: PINKLOCK, abi, functionName: "getTotalLockCount", blockNumber: block }));
  const starts = Array.from({ length: Math.ceil(total / 100) }, (_, i) => i * 100);
  const records: PinkRecord[] = [];
  let failed = 0;
  // about 50 multicalls, six at a time
  for (let g = 0; g < starts.length; g += 6) {
    await Promise.all(
      starts.slice(g, g + 6).map(async (i) => {
        const res = await client.multicall({
          blockNumber: block,
          contracts: Array.from({ length: Math.min(100, total - i) }, (_, k) => ({ address: PINKLOCK, abi, functionName: "getLockById", args: [FIRST_ID + BigInt(i + k)] }) as const),
        });
        for (const r of res) {
          if (r.status !== "success") failed++;
          else {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars -- description is long text the page never shows
            const { description: _description, ...rec } = r.result;
            records.push(rec);
          }
        }
      }),
    );
  }
  return { block, total, records, failed };
}

/** Every PinkLock record, read at one block and kept for 10 minutes: there are thousands, mostly expired or spam. */
export function readPinkSnapshot(): Promise<PinkSnapshot> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const entry = { at: Date.now(), snap: read() };
    entry.snap.catch(() => cache === entry && (cache = undefined));
    cache = entry;
  }
  return cache.snap;
}

/** One token's records, newest 200 at most, straight from the contract's own index. */
export async function readPinkToken(token: Address): Promise<{ block: bigint; records: PinkRecord[] }> {
  const block = await client.getBlockNumber();
  const total = await client.readContract({ address: PINKLOCK, abi, functionName: "totalLockCountForToken", args: [token], blockNumber: block });
  if (total === 0n) return { block, records: [] };
  const start = total > 200n ? total - 200n : 0n;
  // both ends are inclusive, and the end is clamped by the contract
  const records = await client.readContract({ address: PINKLOCK, abi, functionName: "getLocksForToken", args: [token, start, total - 1n], blockNumber: block });
  return { block, records: [...records] };
}

/** A plain lock opens all at once on tgeDate. A vesting lock opens tgeBps then cycleBps every cycle. */
export type PinkSchedule = { opens: bigint; firstBps: number; everySec: number; eachBps: number; fullBy: bigint } | { opens: bigint; firstBps: 10000; fullBy: bigint };

export function schedule(r: Pick<PinkRecord, "tgeDate" | "tgeBps" | "cycle" | "cycleBps">): PinkSchedule {
  if (r.cycle === 0n || r.cycleBps === 0n || r.tgeBps >= 10_000n) return { opens: r.tgeDate, firstBps: 10_000, fullBy: r.tgeDate };
  const cycles = (10_000n - r.tgeBps + r.cycleBps - 1n) / r.cycleBps;
  return { opens: r.tgeDate, firstBps: Number(r.tgeBps), everySec: Number(r.cycle), eachBps: Number(r.cycleBps), fullBy: r.tgeDate + cycles * r.cycle };
}
