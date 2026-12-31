import Link from "next/link";
import { Suspense } from "react";
import { Board, OwnVault } from "./components/board";
import { CardSkeleton } from "./components/card-skeleton";
import { SiteHeader } from "./components/header";
import { Padlock } from "./components/padlock";
import { ScanForm } from "./components/scan-form";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-5xl px-4 pt-10 pb-16 md:px-6 md:pt-20">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_auto]">
          <div className="max-w-2xl">
            <h1 className="font-display text-[56px] leading-[0.95] font-bold tracking-[0.01em] uppercase md:text-[88px]">Who locked their supply?</h1>
            <p className="mt-4 max-w-xl text-lg leading-7 text-ink-2">
              Token locks on X Layer from Q-Lock and PinkLock, ranked by the share of supply they hold. Each one shows the unlock date and what opens it, read live from the chain.
            </p>
            <div className="mt-8">
              <ScanForm />
            </div>
            <p className="text-sm text-ink-2">
              Have a token?{" "}
              <Link className="inline-flex min-h-11 items-center font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink" href="/lock">
                Lock its supply
              </Link>
            </p>
          </div>
          <div className="hidden text-ink-2 lg:block" style={{ ["--tone" as string]: "#3f3f46" }}>
            <Padlock state="idle" size={220} />
          </div>
        </div>

        <Suspense fallback={null}>
          <OwnVault />
        </Suspense>

        <section aria-labelledby="board" className="mt-14 md:mt-20">
          <h2 id="board" className="label mb-4">
            Locked supply, ranked
          </h2>
          <Suspense fallback={<CardSkeleton label="Reading the locks on X Layer. This takes a few seconds." />}>
            <Board />
          </Suspense>
        </section>
      </main>
    </>
  );
}
