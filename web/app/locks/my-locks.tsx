"use client";

import { LockKey } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { erc20Abi } from "viem";
import { positionKind, VaultConfigError } from "@/lib/vault/config";
import { readAllLocks, type LockInfo } from "@/lib/vault/read";
import { ConnectButton } from "../components/connect";
import { TimeLeft, useNow } from "../components/countdown";
import { fmtAmount, fmtDate, NONE } from "../components/format";
import { isoOf } from "../components/proof";
import { TokenIcon } from "../components/token-icon";
import { useWallet } from "../components/wallet-store";
import { VAULT_SOON } from "../lock/ui";
import { publicClient } from "../lock/wallet";

type Mine = { lock: LockInfo; symbol: string | null; what: string };
type Read = { account: string; locks: Mine[]; error?: string };

async function readMine(account: string): Promise<Mine[]> {
  const mine = (await readAllLocks(publicClient)).locks.filter((l) => l.creator === account).reverse();
  const tokens = [...new Set(mine.filter((l) => !l.isNFT).map((l) => l.token))];
  const meta = await publicClient.multicall({
    allowFailure: true,
    contracts: tokens.flatMap((address) => [{ address, abi: erc20Abi, functionName: "symbol" } as const, { address, abi: erc20Abi, functionName: "decimals" } as const]),
  });
  return mine.map((lock) => {
    if (lock.isNFT) return { lock, symbol: null, what: positionKind(lock.token) ? `${positionKind(lock.token)} position ${lock.tokenId}` : `NFT ${lock.tokenId}` };
    const i = tokens.indexOf(lock.token) * 2;
    const [symbol, decimals] = [meta[i], meta[i + 1]];
    const s = symbol.status === "success" ? (symbol.result as string) : null;
    return { lock, symbol: s, what: decimals.status === "success" ? `${fmtAmount(lock.amount, decimals.result as number)} ${s ?? ""}` : (s ?? "Token") };
  });
}

const COLS = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_140px]";

const Empty = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => (
  <div className="gut flex min-h-96 flex-col items-center justify-center py-12 text-center">
    <LockKey size={40} className="text-ink-3" aria-hidden="true" />
    <p className="mt-4 text-base font-semibold">{title}</p>
    <p className="mt-1 mb-4 max-w-sm text-ink-2">{text}</p>
    {children}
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
      (e) => live && setRead({ account, locks: [], error: e instanceof VaultConfigError ? VAULT_SOON : "X Layer did not answer. Reload in a few seconds." }),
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
      <div className="gut py-4">
        <div className="skeleton h-40" role="status" aria-label="Reading your locks" />
      </div>
    );
  if (read.error || !read.locks.length)
    return (
      <Empty title={read.error ? "No locks to show" : "No locks from this wallet"} text={read.error ?? "Lock a token or a liquidity position and it shows up here."}>
        <Link href="/lock" className="btn btn-primary">
          Lock a token
        </Link>
      </Empty>
    );
  return (
    <>
      <div className={`gut h-10 border-b border-line bg-panel text-xs text-ink-3 ${COLS}`} aria-hidden="true">
        <span>Lock</span>
        <span className="max-md:hidden">Unlocks</span>
        <span className="max-md:hidden">Time left</span>
        <span className="text-right">Status</span>
      </div>
      <ul>
        {read.locks.map(({ lock, symbol, what }) => {
          const open = !lock.released && !lock.permanent && Number(lock.unlockTime) <= now;
          const date = lock.permanent ? "Never" : fmtDate(isoOf(lock.unlockTime));
          return (
            <li key={lock.id.toString()} className={`gut relative min-h-16 border-b border-line transition-colors hover:bg-panel ${COLS}`}>
              <div className="flex min-w-0 items-center gap-3">
                {!lock.isNFT && <TokenIcon address={lock.token} symbol={symbol} size={36} />}
                <div className="min-w-0">
                  <p className="truncate text-base leading-5 font-semibold">
                    <Link href={`/lock/${lock.id}`} className="after:absolute after:inset-0">
                      {what}
                    </Link>
                  </p>
                  <p className="mt-1 text-xs leading-4 text-ink-3">
                    Lock {lock.id.toString()}
                    <span className="md:hidden">, {lock.permanent ? "never opens" : date}</span>
                  </p>
                </div>
              </div>
              <span className="max-md:hidden">{date}</span>
              <span className="max-md:hidden">{lock.released || lock.permanent ? NONE : <TimeLeft until={Number(lock.unlockTime)} />}</span>
              <span className="text-right">
                {open ? <span className="chip chip-up">Ready to release</span> : lock.released ? <span className="chip">Released</span> : <span className="chip chip-quantum">{lock.permanent ? "Permanent" : "Locked"}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
