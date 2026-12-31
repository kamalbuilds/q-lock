import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import Link from "next/link";
import { Suspense } from "react";
import { ScanError, scanToken, type TokenScan } from "@/lib/scan";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { CardSkeleton } from "../../components/card-skeleton";
import { SiteHeader } from "../../components/header";
import { nowSec } from "../../components/proof";
import { ProofCard } from "../../components/proof-card";
import { readProof, vaultOrNull } from "../../components/vault-data";
import { NFT_MANAGERS } from "@/lib/vault/config";
import { ScanForm } from "../../components/scan-form";

type Props = { params: Promise<{ ca: string }> };

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = diagnoseAddress(safeDecode((await params).ca));
  return d.ok ? { title: shortAddress(d.address), description: "How much of this X Layer token is locked, the unlock date and what opens the lock." } : { title: "Check a token", robots: { index: false } };
}

const SCAN_ERRORS: Record<ScanError["code"], { title: string; text: (a: string) => string }> = {
  invalid_address: { title: "That address does not check out", text: () => "The capital letters in it do not match its built-in checksum, so a character is probably wrong. Copy it again from where you found it." },
  not_a_contract: { title: "Nothing is deployed there", text: (a) => `There is no contract at ${shortAddress(a)} on X Layer. It may be a wallet, or a token on another chain.` },
  not_erc20: { title: "This is not a token we can read", text: () => "The contract is there, but it does not answer the standard token questions (decimals and total supply)." },
  rpc_unavailable: { title: "X Layer did not answer", text: () => "The network was too slow to answer. Wait a few seconds and try again." },
};

function Problem({ title, text, input, retry }: { title: string; text: string; input: string; retry?: boolean }) {
  return (
    <section role="alert" className="rise rounded-panel border border-unlocked/40 bg-unlocked/10 p-4 md:p-6">
      <h1 className="font-display text-[36px] leading-none font-bold uppercase">{title}</h1>
      <p className="mt-3 max-w-xl text-base leading-6 text-ink-2">{text}</p>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {retry && (
          <a className="btn btn-primary" href={`/t/${encodeURIComponent(input)}`}>
            Try again
          </a>
        )}
        <Link className="btn btn-secondary" href="/">
          Check another token
        </Link>
      </div>
    </section>
  );
}

async function origin() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
}

async function Result({ params }: Props) {
  await connection();
  const raw = safeDecode((await params).ca);
  const d = diagnoseAddress(raw);
  let scan: TokenScan | null = null;
  let proof: Awaited<ReturnType<typeof readProof>> | null = null;
  const now = nowSec();
  let problem: { title: string; text: string; retry: boolean } | null = null;
  if (!d.ok) problem = { title: "That is not an address", text: d.message, retry: false };
  else if (Object.values(NFT_MANAGERS).some((m) => m.toLowerCase() === d.address.toLowerCase()))
    problem = { title: "That is a position manager", text: "It holds liquidity positions, not a token. Locked positions are listed on the home page.", retry: false };
  else {
    try {
      scan = await scanToken(d.address);
      proof = await readProof(scan, now);
    } catch (e) {
      if (!(e instanceof ScanError)) throw e;
      const m = SCAN_ERRORS[e.code];
      problem = { title: m.title, text: m.text(d.address), retry: e.code === "rpc_unavailable" };
    }
  }
  return (
    <>
      <div className="mb-8">
        <ScanForm key={raw} defaultValue={raw} compact />
      </div>
      {scan && proof ? <ProofCard scan={scan} proof={proof} origin={await origin()} now={now} vault={vaultOrNull()} /> : problem && <Problem {...problem} input={raw} />}
    </>
  );
}

export default function TokenPage({ params }: Props) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-5xl px-4 py-6 md:px-6 md:py-10">
        <Suspense fallback={<CardSkeleton />}>
          <Result params={params} />
        </Suspense>
      </main>
    </>
  );
}
