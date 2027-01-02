"use client";

import { LockKey, Plus, Ranking } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Board", icon: Ranking, on: (p: string) => p === "/" || p.startsWith("/t/") },
  { href: "/lock", label: "Lock", icon: Plus, on: (p: string) => p === "/lock" },
  { href: "/locks", label: "My locks", icon: LockKey, on: (p: string) => p === "/locks" || p.startsWith("/lock/") },
];

export function TopNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="hidden items-center gap-6 md:flex">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on(path) ? "page" : undefined} className={`inline-flex min-h-11 items-center text-sm font-semibold hover:text-ink ${t.on(path) ? "text-ink" : "text-ink-3"}`}>
          {t.label}
        </Link>
      ))}
      <Link href="/how" aria-current={path === "/how" ? "page" : undefined} className={`inline-flex min-h-11 items-center text-sm font-semibold hover:text-ink max-lg:hidden ${path === "/how" ? "text-ink" : "text-ink-3"}`}>
        How it works
      </Link>
    </nav>
  );
}

/** Phones only. A token page puts Buy and Share here instead. */
export function TabBar() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="tab-bar fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-line bg-ground pb-[env(safe-area-inset-bottom)] md:hidden">
      {TABS.map((t) => {
        const on = t.on(path);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-semibold ${on ? "text-ink" : "text-ink-3"}`}>
            <t.icon size={20} weight={on ? "fill" : "regular"} aria-hidden="true" />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
