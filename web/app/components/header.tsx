import Link from "next/link";
import { Suspense } from "react";
import { Account } from "./connect";
import { TabBar, TopNav } from "./nav";
import { Mark } from "./padlock";
import { ScanForm } from "./scan-form";
import { readBoard } from "./vault-data";

/** The home page has its own, larger search, so the header leaves its out there. */
export function SiteHeader({ search = true }: { search?: boolean }) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-ground">
        <div className="gut flex h-14 items-center gap-3 md:gap-6">
          <Link href="/" className={`flex min-h-11 shrink-0 items-center gap-2 ${search ? "max-sm:-mx-2.5 max-sm:w-11 max-sm:justify-center" : ""}`} aria-label="Q-Lock home">
            <Mark size={24} />
            <span className={`text-base font-bold ${search ? "max-sm:hidden" : ""}`}>Q-Lock</span>
          </Link>
          <Suspense fallback={<div className="hidden w-56 md:block" />}>
            <TopNav />
          </Suspense>
          <div className="min-w-0 flex-1 md:ml-auto md:max-w-80">
            {search && <ScanForm />}
          </div>
          <Account />
        </div>
      </header>
      <Suspense fallback={null}>
        <TabBar />
      </Suspense>
    </>
  );
}

async function ReadAt() {
  const { at: block, complete } = await readBoard();
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${complete ? "bg-up" : "bg-warn"}`} />
      {block === null ? "Lock records did not answer" : `Board read at block ${block.toLocaleString("en-US")}`}
    </span>
  );
}

/** The fixed bar trading desks keep at the bottom. On small screens it is an ordinary footer. board: false on a page whose numbers have a block of their own. */
export function SiteFooter({ board = true }: { board?: boolean }) {
  const out = "-mb-2 inline-flex min-h-11 items-center hover:text-ink lg:mb-0 lg:min-h-8";
  return (
    <footer className="mt-auto border-t border-line bg-ground text-xs text-ink-3 lg:fixed lg:inset-x-0 lg:bottom-0 lg:z-20 lg:h-8">
      <div className="gut flex flex-wrap items-center gap-x-6 max-lg:py-3 lg:h-full">
        {board && (
          <Suspense fallback={<span className="skeleton h-3 w-40" />}>
            <ReadAt />
          </Suspense>
        )}
        <span className="lg:mr-auto">Prices: OKX and GeckoTerminal</span>
        <span className="basis-full lg:hidden" />
        <Link className={out} href="/how">
          How it works
        </Link>
        <a className={out} href="https://github.com/kamalbuilds/q-lock" target="_blank" rel="noopener noreferrer">
          Source code
        </a>
      </div>
    </footer>
  );
}
