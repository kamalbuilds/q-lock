"use client";

import { LockKey, LockKeyOpen } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { erc20Abi } from "viem";
import { positionKind, VaultConfigError } from "@/lib/vault/config";
import { readAllLocks, type LockInfo } from "@/lib/vault/read";
import { ConnectButton } from "../components/connect";
import { TimeLeft, useNow } from "../components/countdown";
import { fmtAmount, fmtDate, fmtPercent } from "../components/format";
import { isoOf, percentOf } from "../components/proof";
import { LockedToken } from "../components/token-icon";
import { useWallet } from "../components/wallet-store";
import { publicClient } from "../lock/wallet";

type Mine = { lock: LockInfo; symbol: string | null; what: string; /** of supply, null for a position or a supply that did not answer */ percent: number | null };
type Read = { account: string; locks: Mine[]; error?: string };

async function readMine(account: string): Promise<Mine[]> {
  const mine = (await readAllLocks(publicClient)).locks.filter((l) => l.creator === account).reverse();
  const tokens = [...new Set(mine.filter((l) => !l.isNFT).map((l) => l.token))];
  const meta = await publicClient.multicall({
    allowFailure: true,
    contracts: tokens.flatMap((address) => [{ address, abi: erc20Abi, functionName: "symbol" } as const, { address, abi: erc20Abi, functionName: "decimals" } as const, { address, abi: erc20Abi, functionName: "totalSupply" } as const]),
  });
  return mine.map((lock) => {
    if (lock.isNFT) return { lock, symbol: null, percent: null, what: positionKind(lock.token) ? `${positionKind(lock.token)} position ${lock.tokenId}` : `NFT ${lock.tokenId}` };
    const i = tokens.indexOf(lock.token) * 3;
    const [symbol, decimals, supply] = [meta[i], meta[i + 1], meta[i + 2]];
    const s = symbol.status === "success" ? (symbol.result as string) : null;
    return { lock, symbol: s, percent: supply.status === "success" ? percentOf(lock.amount, supply.result as bigint) : null, what: decimals.status === "success" ? `${fmtAmount(lock.amount, decimals.result as number)} ${s ?? ""}` : (s ?? "Token") };
  });
}

const GRID = "grid gap-2 sm:grid-cols-2 md:gap-3 lg:grid-cols-3";

const Empty = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-6 rounded-panel bg-panel p-6 sm:flex-row sm:items-center md:p-8">
    <LockedToken address={null} kind="unknown" state="not_locked" size={88} empty={<LockKey size={32} aria-hidden="true" />} />
    <div>
    <p className="text-xl leading-6 font-bold">{title}</p>
    <p className="mt-1 mb-4 max-w-sm text-ink-2">{text}</p>
    {children}
    </div>
  </div>
);

export function MyLocks() {
  const wallet = useWallet();
  const account = wallet?.account;
  const now = useNow();
  const [read, setRead] = useState<Read | null>(null);
  useEffect(() => {
    if (!account) return;
    let live = true;
    readMine(account).then(
      (locks) => live && setRead({ account, locks }),
      (e) => live && setRead({ account, locks: [], error: e instanceof VaultConfigError ? undefined : "X Layer did not answer. Reload in a few seconds." }),
    );
    return () => {
      live = false;
    };
  }, [account]);

  if (!account)
    return (
      <Empty title="Connect to see your locks" text="Every lock this wallet made is listed here, with its release button once the date comes.">
        <ConnectButton className="btn btn-primary btn-lg" label="Connect wallet" />
      </Empty>
    );
  if (read?.account !== account)
    return (
      <div role="status" aria-label="Reading your locks" className={GRID}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-52 !rounded-panel" />
        ))}
      </div>
    );
  if (read.error)
    return (
      <Empty title="Your locks could not be read" text={read.error}>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      </Empty>
    );
  if (!read.locks.length)
    return (
      <Empty title="No locks from this wallet" text="Lock a token or a liquidity position and it shows up here.">
        <Link href="/lock" className="btn btn-primary">
          Lock a token
        </Link>
      </Empty>
    );
  const ready = (l: LockInfo) => !l.released && !l.permanent && Number(l.unlockTime) <= now;
  // what can be opened today comes first, what is over comes last
  const order = (l: LockInfo) => (ready(l) ? 0 : l.released ? 2 : 1);
  return (
    <ul className={GRID}>
      {[...read.locks]
        .sort((a, b) => order(a.lock) - order(b.lock))
        .map(({ lock, symbol, what, percent }) => {
          const open = ready(lock);
          return (
            <li key={lock.id.toString()} className={`relative flex flex-col rounded-panel p-5 transition-colors ${lock.released ? "bg-panel hover:bg-raised" : "bg-ice-panel hover:bg-ice-panel-hover"}`}>
              <div className="flex items-center gap-4">
                <LockedToken address={lock.isNFT ? null : lock.token} symbol={symbol} kind={lock.released ? "unknown" : "quantum"} state={open || lock.released ? "not_locked" : "locked"} size={56} empty="LP" />
                <div className="min-w-0">
                  <h2 className="text-xl leading-6 font-bold break-words">
                    <Link href={`/lock/${lock.id}`} className="after:absolute after:inset-0 after:rounded-panel focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ice">
                      {lock.released ? `${symbol ?? what}, released` : what}
                    </Link>
                  </h2>
                  <p className="mt-1 text-ink-2">
                    {percent !== null && !lock.released && `${fmtPercent(percent)} of supply, `}lock {lock.id.toString()}
                  </p>
                </div>
              </div>
              <div className="mt-auto flex min-h-9 items-end justify-between gap-3 pt-5">
                {lock.released ? (
                  <span className="text-ink-2">Nothing left in it</span>
                ) : lock.permanent ? (
                  <span>Locked for good</span>
                ) : (
                  <span>
                    {open ? "Date passed" : <><TimeLeft until={Number(lock.unlockTime)} /> left</>}
                    <span className="block text-ink-3">{fmtDate(isoOf(lock.unlockTime))}</span>
                  </span>
                )}
                {open && (
                  <span className="btn btn-primary" aria-hidden="true">
                    <LockKeyOpen size={16} weight="fill" /> Release
                  </span>
                )}
              </div>
            </li>
          );
        })}
    </ul>
  );
}
