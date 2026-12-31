import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SiteHeader } from "../../components/header";
import { ReleasePanel } from "./release-panel";

export const metadata: Metadata = { title: "Release a lock", description: "Open a Q-Lock lock with its key file." };

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  return (
    <>
      <h1 className="font-display text-[40px] leading-none font-bold uppercase">Release lock {id}</h1>
      <p className="mt-3 max-w-xl text-base leading-6 text-ink-2">Open the lock with the key file made when it was created. Your wallet key is not needed to unlock, only to pay the network fee.</p>
      <div className="mt-8">
        <ReleasePanel id={id} />
      </div>
    </>
  );
}

export default function ReleasePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-2xl px-4 py-8 md:px-6 md:py-12">
        <Suspense fallback={<h1 className="font-display text-[40px] leading-none font-bold uppercase">Release lock</h1>}>
          <Body params={params} />
        </Suspense>
      </main>
    </>
  );
}
