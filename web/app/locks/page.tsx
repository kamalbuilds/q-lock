import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "../components/header";
import { MyLocks } from "./my-locks";

export const metadata: Metadata = { title: "My locks", description: "Every Q-Lock lock your wallet made on X Layer, with its release date." };

export default function LocksPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="gut flex min-h-18 items-center justify-between gap-4 border-b border-line py-3">
          <div>
            <h1 className="text-xl font-bold">My locks</h1>
            <p className="mt-1 text-xs leading-4 text-ink-2">Everything this wallet locked in Q-Lock, and when it can be released.</p>
          </div>
          <Link href="/lock" className="btn btn-tint shrink-0">
            New lock
          </Link>
        </div>
        <MyLocks />
      </main>
      <SiteFooter />
    </>
  );
}
