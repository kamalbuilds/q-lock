import { Key, ShieldCheck } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Suspense } from "react";
import { Board, BoardSkeleton, QuickPicks, TopLock } from "./components/board";
import { SiteFooter, SiteHeader } from "./components/header";
import { ScanForm } from "./components/scan-form";

export default function Home() {
  return (
    <>
      <SiteHeader search={false} />
      <main id="main" className="wrap pt-10 pb-16 md:pt-16">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
          <div>
            <h1 className="text-[44px] leading-[1.02] font-extrabold tracking-[-0.035em] md:text-[72px]">Can the dev dump?</h1>
            <p className="mt-4 max-w-xl text-lg leading-7 text-ink-2">See how much of any X Layer coin is locked, when it unlocks, and whether a stolen wallet key is enough to open it.</p>
            <div className="mt-7 max-w-2xl">
              <ScanForm />
            </div>
            <div className="mt-4 min-h-11">
              <Suspense fallback={<div className="skeleton h-11 w-64" />}>
                <QuickPicks />
              </Suspense>
            </div>
          </div>
          <Suspense fallback={<div className="skeleton h-36 rounded-panel lg:h-96 lg:w-80" />}>
            <TopLock />
          </Suspense>
        </div>

        <section aria-labelledby="board" className="mt-14 md:mt-20">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <h2 id="board" className="text-[28px] leading-9 font-bold tracking-[-0.02em]">
              Live locks on X Layer
            </h2>
            <Link href="/lock" className="btn btn-primary btn-sm">
              Lock your supply
            </Link>
          </div>
          <Suspense fallback={<BoardSkeleton />}>
            <Board />
          </Suspense>
        </section>

        <section aria-labelledby="keys" className="mt-16 md:mt-24">
          <h2 id="keys" className="text-[28px] leading-9 font-bold tracking-[-0.02em]">
            The date is half the story. The key is the other half.
          </h2>
          <div className="panel mt-6 grid divide-line max-md:divide-y md:grid-cols-2 md:divide-x">
            <div className="p-5 md:p-8">
              <h3 className="flex items-center gap-2 text-xl font-bold">
                <Key size={24} weight="fill" className="text-steel" aria-hidden="true" /> Wallet key
              </h3>
              <p className="mt-3 max-w-md text-ink-2">On unlock day, whoever holds the dev&apos;s wallet takes the tokens. One phishing link or one leaked seed phrase and that is somebody else.</p>
            </div>
            <div className="p-5 md:p-8">
              <h3 className="flex items-center gap-2 text-xl font-bold text-ice">
                <ShieldCheck size={24} weight="fill" aria-hidden="true" /> Quantum-Locked
              </h3>
              <p className="mt-3 max-w-md text-ink-2">The wallet alone opens nothing. X Layer itself checks a post-quantum signature (ML-DSA-65) from a separate key file before one token moves.</p>
              <Link href="/lock" className="link mt-4 inline-flex min-h-11 items-center font-semibold">
                Quantum-Lock a token
              </Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
