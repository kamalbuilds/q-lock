import type { Metadata } from "next";
import { SiteHeader } from "../components/header";
import { LockWizard } from "./lock-wizard";

export const metadata: Metadata = { title: "Lock tokens", description: "Lock a token or a Uniswap position on X Layer so only a post-quantum key file can open it." };

export default function LockPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-2xl px-4 py-8 md:px-6 md:py-12">
        <h1 className="font-display text-[40px] leading-none font-bold uppercase">Lock tokens</h1>
        <p className="mt-3 max-w-xl text-base leading-6 text-ink-2">Lock a token or a Uniswap position so that only your key file can open it, even if your wallet key is stolen.</p>
        <div className="mt-8">
          <LockWizard />
        </div>
      </main>
    </>
  );
}
