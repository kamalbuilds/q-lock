"use client";

import Link from "next/link";

export default function TokenError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-5xl px-4 py-16 md:px-6">
      <section role="alert" className="rounded-panel border border-unlocked/40 bg-unlocked/10 p-4 md:p-6">
        <h1 className="font-display text-[36px] leading-none font-bold uppercase">Something broke on our side</h1>
        <p className="mt-3 max-w-xl text-base leading-6 text-ink-2">The check did not finish. Your token is fine, this is on us. Try again, and if it keeps happening, come back in a few minutes.</p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <button type="button" className="btn btn-primary" onClick={reset}>
            Try again
          </button>
          <Link className="btn btn-secondary" href="/">
            Check another token
          </Link>
        </div>
      </section>
    </main>
  );
}
