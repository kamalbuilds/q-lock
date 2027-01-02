import { Suspense } from "react";
import { Board, BoardSkeleton, WhyItHolds } from "./components/board";
import { SiteFooter, SiteHeader } from "./components/header";
import { ScanForm } from "./components/scan-form";

export default function Home() {
  return (
    <>
      <SiteHeader search={false} />
      <main id="main" className="page pt-5 pb-16 md:pt-8">
        <h1 className="text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">
          Can the dev dump? <span className="text-ice max-sm:block">Can a hacker?</span>
        </h1>
        <p className="mt-2 text-base leading-6 text-ink-2 max-md:hidden">Check any X Layer coin: how much is locked, until when, and who can open it.</p>
        <div className="mt-4 mb-6 max-w-2xl">
          <ScanForm big />
        </div>
        <Suspense fallback={<BoardSkeleton />}>
          <Board />
          <WhyItHolds />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
