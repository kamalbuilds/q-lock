"use client";

import { WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";

export default function TokenError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className="wrap py-16">
      <section role="alert" className="panel mx-auto max-w-xl p-6 md:p-8">
        <WarningCircle size={32} className="text-warn" aria-hidden="true" />
        <h1 className="mt-4 text-[28px] leading-9 font-extrabold tracking-[-0.02em]">The check did not finish</h1>
        <p className="mt-2 text-ink-2">This is on our side, not the token&apos;s. Try again, and if it keeps happening come back in a few minutes.</p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <button type="button" className="btn btn-primary" onClick={reset}>
            Try again
          </button>
          <Link className="btn btn-secondary" href="/">
            See all locks
          </Link>
        </div>
      </section>
    </main>
  );
}
