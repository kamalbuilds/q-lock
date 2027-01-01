import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter, SiteHeader } from "../components/header";
import { LockWizard } from "./lock-wizard";

export const metadata: Metadata = { title: "Lock a token", description: "Lock a token or a Uniswap position on X Layer so that only your post-quantum key file can open it." };

export default function LockPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-[1024px] px-4 py-8 md:py-12">
        <h1 className="text-[32px] leading-10 font-extrabold tracking-[-0.03em] md:text-[44px] md:leading-[52px]">Lock it so nobody can doubt it</h1>
        <p className="mt-2 mb-7 max-w-xl text-ink-2">Holders get a public proof. You get a key file that opens the lock even if your wallet is ever stolen.</p>
        <Suspense fallback={<div className="skeleton h-96 rounded-panel" />}>
          <LockWizard />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
