import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter, SiteHeader } from "../components/header";
import { LockWizard } from "./lock-wizard";
import { Intro } from "./wizard-intro";

export const metadata: Metadata = { title: "Lock a token", description: "Lock a token or a Uniswap position on X Layer so that only your post-quantum key file can open it." };

export default function LockPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page pt-6 pb-16 md:pt-10">
        <Suspense
          fallback={
            <>
              <Intro />
              <div className="skeleton h-96 !rounded-panel" />
            </>
          }
        >
          <LockWizard />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
