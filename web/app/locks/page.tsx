import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "../components/header";
import { MyLocks } from "./my-locks";

export const metadata: Metadata = { title: "My locks", description: "Every Q-Lock lock your wallet made on X Layer, with its release date." };

export default function LocksPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-4xl px-4 py-8 md:py-12">
        <div className="mb-6 flex items-center justify-between gap-4">
          <h1 className="text-[32px] leading-10 font-extrabold tracking-[-0.03em]">My locks</h1>
          <Link href="/lock" className="btn btn-secondary btn-sm">
            New lock
          </Link>
        </div>
        <MyLocks />
      </main>
      <SiteFooter />
    </>
  );
}
