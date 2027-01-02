import { Key, LockKeyOpen } from "@phosphor-icons/react";
import Link from "next/link";
import type { ReactNode } from "react";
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

type Shown = { icon: ReactNode; tone: string; title: ReactNode; sub: ReactNode; left: ReactNode; action?: ReactNode; foot?: ReactNode; tag?: string };

/** One lock as a tile. The signed-out page shows a real one from PinkLock in the same shape. */
export const LockTile = ({ icon, tone, title, sub, left, action, foot, tag }: Shown) => (
  <div className={`relative flex h-full flex-col rounded-panel p-5 transition-colors ${tone}`}>
    {tag && <span className="chip absolute top-3 right-3 bg-raised text-ink-2">{tag}</span>}
    <div className="flex items-center gap-4">
      {icon}
      <div className="min-w-0">
        {title}
        <p className="mt-1 text-ink-2">{sub}</p>
      </div>
    </div>
    <div className="mt-auto pt-5">
      <p>{left}</p>
      {foot && <div className="text-ink-3">{foot}</div>}
      {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </div>
  </div>
);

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
          const dated = !lock.released && !lock.permanent;
          return (
            <li key={lock.id.toString()}>
              <LockTile
                tone={lock.released ? "bg-panel hover:bg-raised" : "bg-ice-panel hover:bg-ice-panel-hover"}
                icon={<LockedToken address={lock.isNFT ? null : lock.token} symbol={symbol} kind={lock.released ? "unknown" : "quantum"} state={lock.released ? "not_locked" : "locked"} size={56} empty="LP" />}
                title={
                  <Heading className="text-xl leading-6 font-bold break-words">
                    <Link href={`/lock/${lock.id}`} className="after:absolute after:inset-0 after:rounded-panel focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ice">
                      {lock.released ? `${symbol ?? what}, released` : what}
                    </Link>
                  </Heading>
                }
                sub={
                  <>
                    {percent !== null && !lock.released && `${fmtPercent(percent)} of supply, `}
                    <span className="whitespace-nowrap">lock {lock.id.toString()}</span>
                  </>
                }
                left={lock.released ? <span className="text-ink-2">Nothing left in it</span> : lock.permanent ? "Locked for good" : open ? "Date passed" : <><TimeLeft until={Number(lock.unlockTime)} /> left</>}
                foot={
                  dated && (
                    <>
                      <p>
                        {open ? "Opened " : "Opens "}
                        <When at={Number(lock.unlockTime)} />
                      </p>
                      <p className="mt-2 text-xs">
                        Key file ending in <span className="font-mono whitespace-nowrap text-ink-2">{keyEnding(lock.mlDsaPkHash)}</span>
                      </p>
                    </>
                  )
                }
                action={
                  dated && (
                    <>
                      {open && (
                        <span className="btn btn-primary" aria-hidden="true">
                          <LockKeyOpen size={16} weight="fill" /> Release
                        </span>
                      )}
                      <Link href={`/lock/${lock.id}#check-key`} className="btn btn-secondary relative z-1">
                        <Key size={16} aria-hidden="true" /> Check my key
                      </Link>
                    </>
                  )
                }
              />
            </li>
          );
        })}
    </ul>
  );
}
