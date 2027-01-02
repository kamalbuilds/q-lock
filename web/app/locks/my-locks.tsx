"use client";

import { LockKey } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { VaultConfigError } from "@/lib/vault/config";
import { readAllLocks } from "@/lib/vault/read";
import { ConnectButton } from "../components/connect";
import { LockedToken } from "../components/token-icon";
import { VaultNote } from "../components/vault-note";
import { useWallet } from "../components/wallet-store";
import { publicClient } from "../lock/wallet";
import { FindLock } from "./find-lock";
import { describeLocks, GRID, LockTiles, type Tile } from "./lock-tiles";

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

/** What a tile will say, in words only: a made-up coin or number here would read as a real lock. */
const Example = () => (
  <section aria-labelledby="example" className="mt-6">
    <h2 id="example" className="mb-3 font-semibold">
      Example: what a lock looks like
    </h2>
    <div className="max-w-sm rounded-panel border border-dashed border-line-strong bg-ice-panel p-5">
      <div className="flex items-center gap-4">
        <LockedToken address={null} kind="quantum" state="locked" size={56} empty={<LockKey size={20} />} />
        <div>
          <p className="text-xl leading-6 font-bold">Amount and coin</p>
          <p className="mt-1 text-ink-2">Share of supply, lock number</p>
        </div>
      </div>
      <p className="pt-5">Time left</p>
      <p className="text-ink-3">Opening date and time</p>
      <p className="mt-2 text-xs text-ink-3">The ending of its key file name</p>
    </div>
  </section>
);

export function MyLocks() {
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
    <Empty title="Connect to see your locks" text="Every lock this wallet made is listed here, with its release button once the date comes.">
      <ConnectButton className="btn btn-primary btn-lg" label="Connect wallet" />
    </Empty>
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
        Lock a token
      </Link>
      <VaultNote className="mt-2" />
    </Empty>
  ) : (
    <LockTiles tiles={read.locks} heading="h2" />
  );

  return (
    <>
      {mine}
      <FindLock />
      {!account && <Example />}
    </>
  );
}
