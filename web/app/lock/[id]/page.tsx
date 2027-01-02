import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SiteFooter, SiteHeader } from "../../components/header";
import { ReleasePanel } from "./release-panel";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const title = `Lock ${(await params).id.slice(0, 20)}`;
  const description = "A lock in the Q-Lock vault on X Layer. Only its post-quantum key can open it.";
  return { title, description, openGraph: { title, description, siteName: "Q-Lock", type: "website" }, twitter: { card: "summary_large_image", title, description } };
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  return <ReleasePanel id={id} />;
}

export default function ReleasePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page pt-6 pb-16 md:pt-10">
        <Suspense
          fallback={
            <>
              <h1 className="sr-only">Reading the lock</h1>
              <div className="skeleton h-96 !rounded-panel" />
            </>
          }
        >
          <Body params={params} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
