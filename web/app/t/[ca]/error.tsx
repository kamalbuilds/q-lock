"use client";

import { WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";

export default function TokenError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className="gut py-16">
      <section role="alert" className="mx-auto max-w-md py-8 text-center">
        <WarningCircle size={32} className="mx-auto text-warn" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-bold">The check did not finish</h1>
        <p className="mt-2 text-ink-2">This is on our side, not the token&apos;s. Try again, and if it keeps happening come back in a few minutes.</p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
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
