"use client";

import { Compass, LockKey, Plus } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Explore", icon: Compass, on: (p: string) => p === "/" || p.startsWith("/t/") },
  { href: "/lock", label: "Lock", icon: Plus, on: (p: string) => p === "/lock" },
  { href: "/locks", label: "My locks", icon: LockKey, on: (p: string) => p === "/locks" || p.startsWith("/lock/") },
];

export function TopNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on(path) ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-[8px] px-3 text-[15px] font-semibold hover:text-ink ${t.on(path) ? "text-ink" : "text-ink-2"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function TabBar() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-line bg-ground pb-[env(safe-area-inset-bottom)] md:hidden">
      {TABS.map((t) => {
        const on = t.on(path);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[13px] font-semibold ${on ? "text-ink" : "text-ink-2"}`}>
            <t.icon size={22} weight={on ? "fill" : "regular"} aria-hidden="true" />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
