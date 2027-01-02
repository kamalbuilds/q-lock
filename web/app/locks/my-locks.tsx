"use client";

import { CaretRight } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { erc20Abi } from "viem";
import { positionKind, VaultConfigError } from "@/lib/vault/config";
import { readAllLocks, type LockInfo } from "@/lib/vault/read";
import { ConnectButton } from "../components/connect";
import { TimeLeft, useNow } from "../components/countdown";
import { fmtAmount, fmtDate } from "../components/format";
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

const Empty = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => (
  <div className="panel flex flex-col items-start gap-4 p-6 md:p-8">
    <div>
      <p className="text-xl font-bold">{title}</p>
      <p className="mt-1 max-w-xl text-ink-2">{text}</p>
    </div>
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
        <ConnectButton className="btn btn-primary" label="Connect wallet" />
      </Empty>
    );
  if (read?.account !== account) return <div className="skeleton h-40 rounded-panel" role="status" aria-label="Reading your locks" />;
  if (read.error || !read.locks.length)
    return (
      <Empty title={read.error ? "No locks to show" : "No locks from this wallet"} text={read.error ?? "Lock a token or a liquidity position and it shows up here."}>
        <Link href="/lock" className="btn btn-primary">
          Lock a token
        </Link>
      </Empty>
    );
  return (
    <ul className="panel divide-y divide-line overflow-hidden">
      {read.locks.map(({ lock, symbol, what }) => {
        const open = !lock.released && !lock.permanent && Number(lock.unlockTime) <= now;
        return (
          <li key={lock.id.toString()} className="relative flex min-h-[72px] items-center gap-3 px-4 py-3 transition-colors hover:bg-raised md:px-6">
            {!lock.isNFT && <TokenIcon address={lock.token} symbol={symbol} size={44} />}
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">
                <Link href={`/lock/${lock.id}`} className="after:absolute after:inset-0">
                  {what}
                </Link>
              </p>
              <p className="text-sm text-ink-2">{lock.released ? "Released" : lock.permanent ? "Locked for good" : `Opens ${fmtDate(isoOf(lock.unlockTime))}`}</p>
            </div>
            {open ? <span className="chip chip-up">Ready to release</span> : lock.released || lock.permanent ? null : <TimeLeft until={Number(lock.unlockTime)} />}
            <CaretRight size={16} className="text-ink-3" aria-hidden="true" />
          </li>
        );
      })}
    </ul>
  );
}
