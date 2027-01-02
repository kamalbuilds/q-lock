import { Suspense } from "react";
import { Board, BoardSkeleton } from "./components/board";
import { SiteFooter, SiteHeader } from "./components/header";
import { LiveCheck } from "./components/live-check";
import { ScanForm } from "./components/scan-form";

export default function Home() {
  return (
    <>
      <SiteHeader search={false} />
      <main id="main" className="page pt-5 pb-16 md:pt-8">
        <div className="mb-6 grid items-end gap-4 md:mb-8 lg:grid-cols-[minmax(0,1fr)_368px] lg:gap-10">
          <div>
            <h1 className="text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">
              Can the dev dump? <span className="text-ice max-sm:block">Can a hacker?</span>
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-5 text-ink-2 md:text-base md:leading-6">
              Post-quantum token locks on X Layer. An ordinary lock opens with a wallet key, which thieves steal and quantum computers are expected to break. A Q-Lock needs a post-quantum key file.
            </p>
            <div className="mt-4">
              <ScanForm big />
            </div>
          </div>
          <LiveCheck />
        </div>
        <Suspense fallback={<BoardSkeleton />}>
          <Board />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
