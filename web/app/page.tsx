import { Suspense } from "react";
import { Board, BoardSkeleton, Stats } from "./components/board";
import { SiteFooter, SiteHeader } from "./components/header";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page pt-6 pb-16 md:pt-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-3 md:mb-8">
          <h1 className="text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">Can the dev dump? Can a hacker?</h1>
          <Suspense fallback={<div className="skeleton h-5 w-72" />}>
            <Stats />
          </Suspense>
        </div>
        <Suspense fallback={<BoardSkeleton />}>
          <Board />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
