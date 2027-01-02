import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { client } from "@/lib/scan";
import { readLock } from "@/lib/vault/read";
import { SiteFooter, SiteHeader } from "../../components/header";
import { after, byLaunch, vaultOrNull } from "../../components/vault-data";
import { ReleasePanel } from "./release-panel";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const title = `Lock ${(await params).id.slice(0, 20)}`;
  const description = "A lock in the Q-Lock vault on X Layer. Only its post-quantum key can open it.";
  return { title, description, openGraph: { title, description, siteName: "Q-Lock", type: "website" }, twitter: { card: "summary_large_image", title, description } };
}

/** A lock of a coin is a promise by its launch wallet or by somebody else, and the page says which. */
async function Maker({ id }: { id: string }) {
  await connection();
  const vault = vaultOrNull();
  const lock = vault && (await readLock(client, BigInt(id), vault).catch(() => null));
  const launched = lock && !lock.isNFT ? await byLaunch(lock.token, [{ by: lock.creator, amount: lock.amount }], 0n, after(25_000)) : null;
  return launched === null ? null : <span className={`block pb-2 text-xs leading-4 ${launched ? "text-ink-3" : "text-warn"}`}>{launched ? "The launch wallet" : "Not the launch wallet"}</span>;
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  return (
    <ReleasePanel
      id={id}
      maker={
        <Suspense fallback={null}>
          <Maker id={id} />
        </Suspense>
      }
    />
  );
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
