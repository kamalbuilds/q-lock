import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter, SiteHeader } from "../components/header";
import { LockWizard } from "./lock-wizard";

export const metadata: Metadata = { title: "Lock a token", description: "Lock a token or a Uniswap position on X Layer so that only your post-quantum key file can open it." };

export default function LockPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="border-b border-line">
          <div className="gut mx-auto flex min-h-18 max-w-5xl flex-col justify-center py-3">
            <h1 className="text-xl font-bold">Lock a token</h1>
            <p className="mt-1 text-xs leading-4 text-ink-2">Holders get a public proof. You get a key file that opens the lock even if your wallet is ever stolen.</p>
          </div>
        </div>
        <Suspense
          fallback={
            <div className="gut py-6">
              <div className="skeleton mx-auto h-96 max-w-4xl" />
            </div>
          }
        >
          <LockWizard />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
