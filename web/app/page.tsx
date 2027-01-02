import { ArrowRight, ShieldCheck } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Suspense } from "react";
import { Board, BoardSkeleton, Busiest, HeroKeys } from "./components/board";
import { FeeLine } from "./components/fee-line";
import { SiteFooter, SiteHeader } from "./components/header";
import { ScanForm } from "./components/scan-form";

export default function Home() {
  return (
    <>
      <SiteHeader search={false} />
      <main id="main" className="page pt-6 pb-16 md:pt-12">
        <div className="grid items-center gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1fr)_480px]">
          <div>
            <h1 className="text-[32px] leading-9 font-bold tracking-[-0.02em] md:text-[56px] md:leading-15">
              Can the dev dump?
              <span className="block text-ice">Can a hacker?</span>
            </h1>
            <p className="mt-3 max-w-xl text-base leading-6 text-ink-2 md:mt-4 md:text-lg md:leading-7">Check how much of any X Layer coin is locked. Devs lock theirs here with a post-quantum key, so a stolen wallet can&apos;t open it.</p>
            <div className="mt-5 max-w-xl md:mt-7">
              <ScanForm big />
            </div>
            <div className="mt-3 flex max-w-xl flex-wrap items-center gap-x-5 gap-y-1">
              <Link href="/lock" className="btn btn-tint">
                <ShieldCheck size={16} weight="fill" aria-hidden="true" /> I&apos;m a dev, lock my supply
              </Link>
              <Link href="/how" className="inline-flex min-h-11 items-center gap-1 font-semibold text-ink-2 hover:text-ink">
                How it works <ArrowRight size={14} weight="bold" aria-hidden="true" />
              </Link>
            </div>
            <p className="mt-3 max-w-xl text-sm leading-5 text-ink-3">
              <FeeLine />
            </p>
          </div>
          <Suspense fallback={<div className="skeleton min-h-80 !rounded-panel" />}>
            <HeroKeys />
          </Suspense>
        </div>
        <Suspense fallback={<BoardSkeleton />}>
          <Busiest />
          <Board />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
