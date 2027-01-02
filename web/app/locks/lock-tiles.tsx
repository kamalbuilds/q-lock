import { LockKeyOpen } from "@phosphor-icons/react";
import Link from "next/link";
import { erc20Abi } from "viem";
import { askEach } from "@/lib/rpc";
import { positionKind } from "@/lib/vault/config";
import type { LockInfo } from "@/lib/vault/read";
import { TimeLeft, useNow, When } from "../components/countdown";
import { fmtAmount, fmtPercent } from "../components/format";
import { percentOf } from "../components/proof";
import { LockedToken } from "../components/token-icon";
import { publicClient } from "../lock/wallet";
import { keyEnding } from "./find";

export type Tile = { lock: LockInfo; symbol: string | null; what: string; /** of supply, null for a position or a supply that did not answer */ percent: number | null };

/** Names the coin behind each lock. */
export async function describeLocks(locks: LockInfo[]): Promise<Tile[]> {
  const tokens = [...new Set(locks.filter((l) => !l.isNFT).map((l) => l.token))];
  const meta = await askEach(publicClient, {
    per: 3,
    contracts: tokens.flatMap((address) => [{ address, abi: erc20Abi, functionName: "symbol" } as const, { address, abi: erc20Abi, functionName: "decimals" } as const, { address, abi: erc20Abi, functionName: "totalSupply" } as const]),
  });
  return locks.map((lock) => {
    if (lock.isNFT) return { lock, symbol: null, percent: null, what: positionKind(lock.token) ? `${positionKind(lock.token)} position ${lock.tokenId}` : `NFT ${lock.tokenId}` };
    const i = tokens.indexOf(lock.token) * 3;
    const [symbol, decimals, supply] = [meta[i], meta[i + 1], meta[i + 2]];
    const s = symbol.status === "success" ? (symbol.result as string) : null;
    return { lock, symbol: s, percent: supply.status === "success" ? percentOf(lock.amount, supply.result as bigint) : null, what: decimals.status === "success" ? `${fmtAmount(lock.amount, decimals.result as number)} ${s ?? ""}` : (s ?? "Token") };
  });
}

export const GRID = "grid gap-2 sm:grid-cols-2 md:gap-3 lg:grid-cols-3";

export function LockTiles({ tiles, heading: Heading }: { tiles: Tile[]; heading: "h2" | "h3" }) {
  const now = useNow();
  const ready = (l: LockInfo) => !l.released && !l.permanent && Number(l.unlockTime) <= now;
  // what can be opened today comes first, what is over comes last
  const order = (l: LockInfo) => (ready(l) ? 0 : l.released ? 2 : 1);
  return (
    <ul className={GRID}>
      {[...tiles]
        .sort((a, b) => order(a.lock) - order(b.lock))
        .map(({ lock, symbol, what, percent }) => {
          const open = ready(lock);
          return (
            <li key={lock.id.toString()} className={`relative flex flex-col rounded-panel p-5 transition-colors ${lock.released ? "bg-panel hover:bg-raised" : "bg-ice-panel hover:bg-ice-panel-hover"}`}>
              <div className="flex items-center gap-4">
                <LockedToken address={lock.isNFT ? null : lock.token} symbol={symbol} kind={lock.released ? "unknown" : "quantum"} state={lock.released ? "not_locked" : "locked"} size={56} empty="LP" />
                <div className="min-w-0">
                  <Heading className="text-xl leading-6 font-bold break-words">
                    <Link href={`/lock/${lock.id}`} className="after:absolute after:inset-0 after:rounded-panel focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ice">
                      {lock.released ? `${symbol ?? what}, released` : what}
                    </Link>
                  </Heading>
                  <p className="mt-1 text-ink-2">
                    {percent !== null && !lock.released && `${fmtPercent(percent)} of supply, `}
                    <span className="whitespace-nowrap">lock {lock.id.toString()}</span>
                  </p>
                </div>
              </div>
              <div className="mt-auto pt-5">
                <div className="flex min-h-9 items-end justify-between gap-3">
                  {lock.released ? (
                    <span className="text-ink-2">Nothing left in it</span>
                  ) : lock.permanent ? (
                    <span>Locked for good</span>
                  ) : (
                    <span>{open ? "Date passed" : <><TimeLeft until={Number(lock.unlockTime)} /> left</>}</span>
                  )}
                  {open && (
                    <span className="btn btn-primary" aria-hidden="true">
                      <LockKeyOpen size={16} weight="fill" /> Release
                    </span>
                  )}
                </div>
                {!lock.released && !lock.permanent && (
                  <div className="text-ink-3">
                    <p>
                      {open ? "Opened " : "Opens "}
                      <When at={Number(lock.unlockTime)} />
                    </p>
                    <p className="mt-2 text-xs">
                      Key file ending in <span className="font-mono whitespace-nowrap text-ink-2">{keyEnding(lock.mlDsaPkHash)}</span>
                    </p>
                  </div>
                )}
              </div>
            </li>
          );
        })}
    </ul>
  );
}
