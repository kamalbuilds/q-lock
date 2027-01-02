import type { Metadata } from "next";
import { Suspense } from "react";
import { FeeLine } from "../components/fee-line";
import { SiteFooter, SiteHeader } from "../components/header";
import { LockWizard } from "./lock-wizard";

export const metadata: Metadata = { title: "Lock a token", description: "Lock a token or a Uniswap position on X Layer so that only your post-quantum key file can open it." };

export default function LockPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page pt-6 pb-16 md:pt-10">
        <h1 className="text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">Lock your supply</h1>
        <p className="mt-2 max-w-xl text-base leading-6 text-ink-2">Holders get a public proof. Your key file opens the lock, so a stolen wallet does not.</p>
        <p className="mt-2 mb-6 max-w-xl text-sm leading-5 text-ink-3">
          <FeeLine />
        </p>
        <Suspense fallback={<div className="skeleton h-96 !rounded-panel" />}>
          <LockWizard />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
