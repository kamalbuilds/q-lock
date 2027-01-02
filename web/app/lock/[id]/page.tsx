import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SiteFooter, SiteHeader } from "../../components/header";
import { ReleasePanel } from "./release-panel";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: `Lock ${(await params).id.slice(0, 20)}`, description: "A lock in the Q-Lock vault on X Layer. Only its post-quantum key file can open it." };
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  return (
    <div className="max-w-3xl">
      <ReleasePanel id={id} />
    </div>
  );
}

export default function ReleasePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="wrap py-8 md:py-12">
        <Suspense fallback={<div className="skeleton h-80 rounded-panel" />}>
          <Body params={params} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
