import Link from "next/link";
import { Padlock } from "./padlock";

export function SiteHeader() {
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 md:px-6">
        <Link href="/" className="flex min-h-11 items-center gap-2 text-ink no-underline" aria-label="Q-Lock home">
          <span className="text-ink">
            <Padlock state="locked" size={20} tone="#fafafa" forImage />
          </span>
          <span className="font-display text-[22px] leading-none font-bold tracking-[0.06em] uppercase">Q-Lock</span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-4">
          <Link href="/lock" className="inline-flex min-h-11 items-center text-sm font-semibold text-ink-2 hover:text-ink">
            Lock a token
          </Link>
          <p className="rounded-full border border-line-strong px-3 py-1 text-xs font-semibold text-ink-2">X Layer</p>
        </nav>
      </div>
    </header>
  );
}
