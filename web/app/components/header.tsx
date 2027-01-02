import Link from "next/link";
import { Suspense } from "react";
import { Account } from "./connect";
import { TabBar, TopNav } from "./nav";
import { Mark } from "./padlock";
import { ScanForm } from "./scan-form";

/** The home page carries its own large search, so it turns this one off. */
export function SiteHeader({ search = true }: { search?: boolean }) {
  return (
    <>
      <header className="border-b border-line">
        <div className="wrap flex min-h-16 flex-wrap items-center gap-x-4 py-2">
          <Link href="/" className="flex min-h-11 items-center gap-2" aria-label="Q-Lock home">
            <Mark size={28} />
            <span className="text-xl font-extrabold tracking-[-0.02em]">Q-Lock</span>
          </Link>
          <Suspense fallback={<div className="hidden md:block md:w-64" />}>
            <TopNav />
          </Suspense>
          {search && (
            <div className="order-last w-full py-2 md:order-none md:ml-auto md:w-80 md:py-0">
              <ScanForm compact />
            </div>
          )}
          <div className={`ml-auto flex items-center gap-2 ${search ? "md:ml-0" : ""}`}>
            <Account />
          </div>
        </div>
      </header>
      <Suspense fallback={null}>
        <TabBar />
      </Suspense>
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-line pb-24 md:pb-0">
      <div className="wrap flex flex-wrap items-center gap-x-6 gap-y-1 py-4 text-sm text-ink-2">
        <p className="mr-auto flex items-center gap-2">
          <Mark size={18} color="#a8b0ba" /> Locks on X Layer that a stolen wallet key cannot open.
        </p>
        <a className="inline-flex min-h-11 items-center hover:text-ink" href="https://github.com/kamalbuilds/q-lock" target="_blank" rel="noopener noreferrer">
          Source code
        </a>
        <a className="inline-flex min-h-11 items-center hover:text-ink" href="https://github.com/kamalbuilds/q-lock/blob/master/docs/ARCHITECTURE.md" target="_blank" rel="noopener noreferrer">
          How it works
        </a>
      </div>
    </footer>
  );
}
