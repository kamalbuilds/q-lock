import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import Link from "next/link";
import { cache, Suspense } from "react";
import { WarningCircle } from "@phosphor-icons/react/dist/ssr";
import { getAddress } from "viem";
import { readListed, readMarket, type Market } from "@/lib/market";
import { ScanError, scanToken, type TokenScan } from "@/lib/scan";
import { NFT_MANAGERS } from "@/lib/vault/config";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { fmtDate, fmtPercent } from "../../components/format";
import { SiteFooter, SiteHeader } from "../../components/header";
import { nowSec } from "../../components/proof";
import { ProofCard, ProofSkeleton } from "../../components/proof-card";
import { readProof, readTokenPositions, vaultOrNull, type PositionRow, type Proof } from "../../components/vault-data";

type Props = { params: Promise<{ ca: string }> };

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// the title and the page ask for the same things, so one request reads them once and at one time
const scanOnce = cache(async (address: string) => ({ scan: await scanToken(address), now: nowSec() }));
const proofOnce = cache(readProof);

/** The line under a shared link: what is locked and until when, from the same reads as the page. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const d = diagnoseAddress(safeDecode((await params).ca));
  if (!d.ok) return { title: "Check a token", robots: { index: false } };
  try {
    const { scan, now } = await scanOnce(d.address);
    const { status, notes } = await proofOnce(scan, now);
    const tag = scan.symbol.value ? `$${scan.symbol.value}` : shortAddress(d.address);
    const title =
      status.state === "locked" || status.state === "partly_locked" ? `${tag}: ${notes.length ? "at least " : ""}${fmtPercent(status.lockedPercent)} of supply locked ${status.unlocksAt === null ? "for good" : `until ${fmtDate(status.unlocksAt)}`}` : status.state === "not_locked" ? `${tag}: ${status.note ? "under 1% of supply locked" : "no lock found"}` : tag;
    const description = `Can the dev dump ${tag}? See the share locked, the unlock date and what opens the lock, read live from X Layer.`;
    return { title, description, openGraph: { title, description, url: `/t/${d.address}`, siteName: "Q-Lock", type: "website" }, twitter: { card: "summary_large_image", title, description } };
  } catch {
    return { title: shortAddress(d.address) };
  }
}

const SCAN_ERRORS: Record<ScanError["code"], { title: string; text: (a: string) => string }> = {
  invalid_address: { title: "That address does not check out", text: () => "The capital letters in it do not match its built-in checksum, so a character is probably wrong. Copy it again from where you found it." },
  not_a_contract: { title: "Nothing is deployed there", text: (a) => `There is no contract at ${shortAddress(a)} on X Layer. It may be a wallet, or a token on another chain.` },
  not_erc20: { title: "This is not a token we can read", text: () => "The contract is there, but it does not answer the standard token questions (decimals and total supply)." },
  rpc_unavailable: { title: "X Layer did not answer", text: () => "The network was too slow to answer. Wait a few seconds and try again." },
};

function Problem({ title, text, input, retry }: { title: string; text: string; input: string; retry?: boolean }) {
  return (
    <section role="alert" className="gut mx-auto flex max-w-md flex-col items-center py-16 text-center">
      <WarningCircle size={32} className="text-warn" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-bold">{title}</h1>
      <p className="mt-2 text-ink-2">{text}</p>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {retry && (
          <a className="btn btn-primary" href={`/t/${encodeURIComponent(input)}`}>
            Try again
          </a>
        )}
        <Link className="btn btn-secondary" href="/">
          See all locks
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
  let read: { proof: Proof; market: Market | null; positions: PositionRow[]; openedAt: number | null } | null = null;
  let now = 0n;
  let problem: { title: string; text: string; retry: boolean } | null = null;
  if (!d.ok) problem = { title: "That is not an address", text: d.message, retry: false };
  else if (Object.values(NFT_MANAGERS).some((m) => m.toLowerCase() === d.address.toLowerCase()))
    problem = { title: "That is a position manager", text: "It holds liquidity positions, not a token. Locked positions are listed on the home page.", retry: false };
  else {
    try {
      ({ scan, now } = await scanOnce(d.address));
      const token = getAddress(scan.address);
      const [proof, market, positions, listed] = await Promise.all([proofOnce(scan, now), readMarket(token), readTokenPositions(token, now), readListed([token])]);
      read = { proof, market, positions, openedAt: listed.get(token)?.openedAt ?? null };
    } catch (e) {
      if (!(e instanceof ScanError)) throw e;
      const m = SCAN_ERRORS[e.code];
      problem = { title: m.title, text: m.text(d.address), retry: e.code === "rpc_unavailable" };
    }
  }
  if (scan && read) return <ProofCard scan={scan} {...read} origin={await origin()} now={now} vault={vaultOrNull()} />;
  return problem && <Problem {...problem} input={raw} />;
}

export default function TokenPage({ params }: Props) {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <Suspense fallback={<ProofSkeleton />}>
          <Result params={params} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
