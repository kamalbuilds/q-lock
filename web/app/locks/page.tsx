import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { shortAddress } from "../components/address";
import { SiteFooter, SiteHeader } from "../components/header";
import { groups } from "../components/arrange";
import { readBoard } from "../components/vault-data";
import { VaultNote, vaultOpen } from "../components/vault-note";
import { MyLocks } from "./my-locks";

export const metadata: Metadata = { title: "My locks", description: "Every Q-Lock lock your wallet made on X Layer, with its release date." };

/** The largest lock of a coin that really trades, from the board as it is now. */
async function WithExample() {
  const { rows } = await readBoard();
  const r = groups(rows, "share").wallet[0] ?? rows[0];
  return <MyLocks example={r ? { token: r.token, symbol: r.symbol ?? shortAddress(r.token), percent: r.percent, opens: r.nearest === null ? null : Number(r.nearest), locker: r.lockers.join(" and ") } : null} />;
}

export default function LocksPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page pt-6 pb-16 md:pt-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">My locks</h1>
          <Link href="/lock" className="btn btn-tint shrink-0">
            {vaultOpen() ? "New lock" : "Prepare a lock"}
          </Link>
          <VaultNote className="w-full" />
        </div>
        <Suspense fallback={<MyLocks example={null} />}>
          <WithExample />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
