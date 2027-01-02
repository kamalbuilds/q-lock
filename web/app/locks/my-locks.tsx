"use client";

import { LockKey } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { VaultConfigError } from "@/lib/vault/config";
import { readAllLocks } from "@/lib/vault/read";
import { ConnectButton } from "../components/connect";
import { LockedToken } from "../components/token-icon";
import { TimeLeft, When } from "../components/countdown";
import { fmtPercent } from "../components/format";
import { vaultOpen } from "../components/vault-note";
import { useWallet } from "../components/wallet-store";
import { publicClient } from "../lock/wallet";
import { FindLock } from "./find-lock";
import { describeLocks, GRID, LockTile, LockTiles, type Tile } from "./lock-tiles";

type Read = { account: string; locks: Tile[]; error?: string };

const readMine = async (account: string) => describeLocks((await readAllLocks(publicClient)).locks.filter((l) => l.creator === account).reverse());

const Empty = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-6 rounded-panel bg-panel p-6 sm:flex-row sm:items-center md:p-8">
    <LockedToken address={null} kind="unknown" state="not_locked" size={88} empty={<LockKey size={32} aria-hidden="true" />} />
    <div>
      <h2 className="text-xl leading-6 font-bold">{title}</h2>
      <p className="mt-1 mb-4 max-w-sm text-ink-2">{text}</p>
      {children}
    </div>
  </div>
);

/** A lock that is really on X Layer, shown the way this page shows yours. */
export type Example = { token: string; symbol: string; percent: number; opens: number | null; locker: string };

const ExampleTile = ({ e }: { e: Example }) => (
  <LockTile
    tag="Example"
    tone="bg-panel hover:bg-raised"
    icon={<LockedToken address={e.token} symbol={e.symbol} kind="wallet" state="locked" size={56} />}
    title={
      <h2 className="text-xl leading-6 font-bold break-words">
        <Link href={`/t/${e.token}`} className="after:absolute after:inset-0 after:rounded-panel focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ice">
          {fmtPercent(e.percent)} of {e.symbol}
        </Link>
      </h2>
    }
    sub={`A real lock on ${e.locker}`}
    left={e.opens === null ? "Locked for good" : <><TimeLeft until={e.opens} /> left</>}
    foot={
      <>
        {e.opens !== null && (
          <p>
            Opens <When at={e.opens} />
          </p>
        )}
        <p className="mt-2 text-xs">Yours also name the key file that opens them, with a button to check it.</p>
      </>
    }
  />
);

export function MyLocks({ example }: { example: Example | null }) {
  const wallet = useWallet();
  const account = wallet?.account;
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

  const mine = !account ? (
    <div className="grid gap-3 lg:grid-cols-2">
      <Empty title="Connect to see your locks" text="Every lock this wallet made is listed here, with its release button once the date comes.">
        <ConnectButton className="btn btn-primary btn-lg" label="Connect wallet" />
      </Empty>
      {example && <ExampleTile e={example} />}
    </div>
  ) : read?.account !== account ? (
    <div role="status" aria-label="Reading your locks" className={GRID}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="skeleton h-52 !rounded-panel" />
      ))}
    </div>
  ) : read.error ? (
    <Empty title="Your locks could not be read" text={read.error}>
      <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
        Reload
      </button>
    </Empty>
  ) : !read.locks.length ? (
    <Empty title="No locks from this wallet" text="Lock a token or a liquidity position and it shows up here.">
      <Link href="/lock" className="btn btn-primary">
        {vaultOpen() ? "Lock a token" : "Prepare a lock"}
      </Link>
    </Empty>
  ) : (
    <LockTiles tiles={read.locks} heading="h2" />
  );

  return (
    <>
      {mine}
      {vaultOpen() && <FindLock />}
    </>
  );
}
