import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "../components/header";
import { VaultNote } from "../components/vault-note";
import { MyLocks } from "./my-locks";

export const metadata: Metadata = { title: "My locks", description: "Every Q-Lock lock your wallet made on X Layer, with its release date." };

export default function LocksPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page pt-6 pb-16 md:pt-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">My locks</h1>
          <Link href="/lock" className="btn btn-tint shrink-0">
            New lock
          </Link>
          <VaultNote className="w-full sm:text-right" />
        </div>
        <MyLocks />
      </main>
      <SiteFooter />
    </>
  );
}
