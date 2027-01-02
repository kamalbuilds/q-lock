import { Key, ShieldCheck } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Suspense } from "react";
import { Board, BoardSkeleton, Stats } from "./components/board";
import { SiteFooter, SiteHeader } from "./components/header";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="gut flex min-h-18 flex-wrap items-center gap-x-12 gap-y-3 border-b border-line py-3">
          <div>
            <h1 className="text-xl font-bold">Can the dev dump?</h1>
            <p className="mt-1 text-xs leading-4 text-ink-2">Every X Layer coin with its locked supply, unlock date and the key that opens it.</p>
          </div>
          <div className="min-h-10 max-md:w-full">
            <Suspense fallback={<div className="skeleton h-10 w-72" />}>
              <Stats />
            </Suspense>
          </div>
          <Link href="/lock" className="btn btn-tint ml-auto max-md:hidden">
            <ShieldCheck size={16} weight="fill" aria-hidden="true" /> Lock your supply
          </Link>
        </div>

        <Suspense fallback={<BoardSkeleton />}>
          <Board />
        </Suspense>

        <dl className="gut grid gap-x-12 gap-y-4 py-6 text-ink-2 md:grid-cols-2">
          <div>
            <dt className="flex items-center gap-2 font-semibold text-ink">
              <Key size={16} weight="fill" className="text-steel" aria-hidden="true" /> Wallet key
            </dt>
            <dd className="mt-1 max-w-xl">On unlock day whoever holds the dev&apos;s wallet takes the tokens. One leaked seed phrase and that is somebody else.</dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 font-semibold text-ice">
              <ShieldCheck size={16} weight="fill" aria-hidden="true" /> Quantum-Locked
            </dt>
            <dd className="mt-1 max-w-xl">The wallet alone opens nothing. X Layer itself checks a post-quantum signature from a separate key file before one token moves.</dd>
          </div>
        </dl>
      </main>
      <SiteFooter />
    </>
  );
}
