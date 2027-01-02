import { getAddress, parseAbi, type Address } from "viem";
import { inSteps } from "../app/components/proof.ts";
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
/** how soon an incomplete read is tried again, here and for the board built on it */
export const RETRY_MS = 30_000;
let cache: { until: number; snap: PinkSnapshot } | undefined;

export async function readPinkRecords(c: Pick<typeof client, "getBlockNumber" | "readContract" | "multicall"> = client, wait = 1000): Promise<PinkSnapshot> {
  const block = await c.getBlockNumber();
  const total = Number(await c.readContract({ address: PINKLOCK, abi, functionName: "getTotalLockCount", blockNumber: block }));
  const records: PinkRecord[] = [];
  let missing = Array.from({ length: total }, (_, i) => FIRST_ID + BigInt(i));
  // about 50 multicalls, six at a time; the public RPC drops one now and then, so what is missing is asked for again
  for (let tries = 0; missing.length && tries < 4; tries++) {
    if (tries) await new Promise((done) => setTimeout(done, wait * tries));
    const asked = missing;
    missing = [];
    for (let g = 0; g < asked.length; g += 600) {
      await Promise.all(
        Array.from({ length: Math.ceil(Math.min(600, asked.length - g) / 100) }, async (_, k) => {
          const ids = asked.slice(g + k * 100, g + k * 100 + 100);
          const res = await c.multicall({ blockNumber: block, contracts: ids.map((id) => ({ address: PINKLOCK, abi, functionName: "getLockById", args: [id] }) as const) });
          res.forEach((r, i) => {
            if (r.status !== "success") return void missing.push(ids[i]);
            // eslint-disable-next-line @typescript-eslint/no-unused-vars -- description is long text the page never shows
            const { description: _description, ...rec } = r.result;
            records.push(rec);
          });
        }),
      );
    }
  }
  const failed = missing.length;
  return { block, total, records, failed };
}

/** Every PinkLock record, read at one block and kept for 10 minutes: there are thousands, mostly expired or spam. Only finished reads are kept: a cached page must not wait on another request's promise. */
export async function readPinkSnapshot(): Promise<PinkSnapshot> {
  if (cache && Date.now() < cache.until) return cache.snap;
  const snap = await readPinkRecords();
  // one with holes in it is read again as soon as the board is
  cache = { until: Date.now() + (snap.failed ? RETRY_MS : TTL_MS), snap };
  return snap;
}

/** Every record for one token, read at one block straight from the contract's own index. */
export async function readPinkToken(token: Address, c: Pick<typeof client, "getBlockNumber" | "readContract"> = client, at?: bigint): Promise<{ block: bigint; records: PinkRecord[] }> {
  const block = at ?? (await c.getBlockNumber());
  const total = await c.readContract({ address: PINKLOCK, abi, functionName: "totalLockCountForToken", args: [token], blockNumber: block });
  const records: PinkRecord[] = [];
  const size = 200n;
  for (let group = 0n; group < total; group += size * 6n) {
    const starts: bigint[] = [];
    for (let start = group; start < total && start < group + size * 6n; start += size) starts.push(start);
    const pages = await Promise.all(
      starts.map(async (start) => {
        // both ends are inclusive
        const end = start + size < total ? start + size - 1n : total - 1n;
        const page = await c.readContract({ address: PINKLOCK, abi, functionName: "getLocksForToken", args: [token, start, end], blockNumber: block });
        if (BigInt(page.length) !== end - start + 1n) throw new Error("PinkLock returned an incomplete page of lock records.");
        return [...page];
      }),
    );
    for (const page of pages) records.push(...page);
  }
  return { block, records };
}

/** A plain lock opens all at once on tgeDate. A vesting lock opens tgeBps then cycleBps every cycle. */
export type PinkSchedule = { opens: bigint; firstBps: number; everySec: number; eachBps: number; fullBy: bigint } | { opens: bigint; firstBps: 10000; fullBy: bigint };

export function schedule(r: Pick<PinkRecord, "tgeDate" | "tgeBps" | "cycle" | "cycleBps">): PinkSchedule {
  if (!inSteps(r)) return { opens: r.tgeDate, firstBps: 10_000, fullBy: r.tgeDate };
  const cycles = (10_000n - r.tgeBps + r.cycleBps - 1n) / r.cycleBps;
  return { opens: r.tgeDate, firstBps: Number(r.tgeBps), everySec: Number(r.cycle), eachBps: Number(r.cycleBps), fullBy: r.tgeDate + cycles * r.cycle };
}
