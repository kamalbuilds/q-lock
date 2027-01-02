import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import Link from "next/link";
import { cache, Suspense } from "react";
import { WarningCircle } from "@phosphor-icons/react/dist/ssr";
import { erc20Abi, getAddress, type Address } from "viem";
import { readMarket, sameTicker, type Market } from "@/lib/market";
import { client, ScanError, scanToken, type TokenScan } from "@/lib/scan";
import { NFT_MANAGERS } from "@/lib/vault/config";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { fmtDate, fmtPercent } from "../../components/format";
import { SiteFooter, SiteHeader } from "../../components/header";
import { nowSec, percentOf } from "../../components/proof";
import { DevAnswer, DevPending, ProofCard, ProofSkeleton } from "../../components/proof-card";
import { readDev, readProof, readTokenPositions, vaultOrNull, type PositionRow, type Proof } from "../../components/vault-data";
import { PasteAnother } from "../paste-another";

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
      status.state === "locked" || status.state === "partly_locked" ? `${tag}: ${notes.length ? "at least " : ""}${fmtPercent(status.lockedPercent)} of supply locked ${status.unlocksAt === null ? "for good" : `until ${fmtDate(status.unlocksAt)}`}` : status.state === "not_locked" ? `${tag}: ${status.note ? "under 1% of supply locked" : "no supply lock found"}` : tag;
    const description = `Can the dev dump ${tag}? See the share locked, the unlock date and what opens the lock, read live from X Layer.`;
    return { title, description, openGraph: { title, description, url: `/t/${d.address}`, siteName: "Q-Lock", type: "website" }, twitter: { card: "summary_large_image", title, description } };
  } catch {
    return { title: shortAddress(d.address) };
  }
}

const NO_COIN = "No coin at this address on X Layer";
const SCAN_ERRORS: Record<ScanError["code"], { title: string; text: string }> = {
  invalid_address: { title: "That address does not check out", text: "The capital letters in it do not match its built-in checksum, so a character is probably wrong. Copy it again from where you found it." },
  not_a_contract: { title: NO_COIN, text: "It may be a wallet, or a coin on another chain." },
  not_erc20: { title: NO_COIN, text: "There is something here, but it is not a coin." },
  rpc_unavailable: { title: "X Layer did not answer", text: "The network was too slow to answer. Wait a few seconds and try again." },
};

function Problem({ title, text, input, retry }: { title: string; text: string; input: string; retry?: boolean }) {
  return (
    <section role="alert" className="gut mx-auto flex max-w-md flex-col items-center py-16 text-center">
      <WarningCircle size={32} className="text-warn" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-bold">{title}</h1>
      <p className="mt-2 text-ink-2">{text}</p>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {retry ? (
          <a className="btn btn-primary" href={`/t/${encodeURIComponent(input)}`}>
            Try again
          </a>
        ) : (
          <PasteAnother />
        )}
        <Link className="btn btn-secondary" href="/">
          See all locks
        </Link>
      </div>
    </section>
  );
}

/** Silent when no other coin has the ticker, or when the search did not answer. */
async function Ticker({ symbol, address }: { symbol: string; address: Address }) {
  const n = await sameTicker(symbol, address);
  return n ? (
    <p className="mt-1 text-sm leading-5 text-warn">
      {n === 1 ? "1 other coin uses" : `${n} other coins use`} this ticker. Check the address.
    </p>
  ) : null;
}

/** The launch wallet's balance, read again at a block we can name. The first look for a coin takes a few seconds. */
async function Dev({ token, symbol, supply }: { token: Address; symbol: string; supply: bigint }) {
  const launch = await readDev(token, supply);
  let dev: { wallet: Address; percent: number; block: bigint } | null = null;
  if (launch)
    try {
      const block = await client.getBlockNumber();
      const held = await client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [launch.wallet], blockNumber: block });
      dev = { wallet: launch.wallet, percent: percentOf(held, supply), block };
    } catch (e) {
      console.error("launch wallet balance", token, e instanceof Error ? e.message.split("\n")[0] : e);
    }
  return <DevAnswer token={token} symbol={symbol} dev={dev} />;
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
  let read: { proof: Proof; market: Market | null; positions: PositionRow[] } | null = null;
  let now = 0n;
  let problem: { title: string; text: string; retry: boolean } | null = null;
  if (!d.ok) problem = { title: "That is not an address", text: d.message, retry: false };
  else if (Object.values(NFT_MANAGERS).some((m) => m.toLowerCase() === d.address.toLowerCase()))
    problem = { title: "That is a position manager", text: "It holds liquidity positions, not a token. Locked positions are listed on the home page.", retry: false };
  else {
    try {
      ({ scan, now } = await scanOnce(d.address));
      const token = getAddress(scan.address);
      const [proof, market, positions] = await Promise.all([proofOnce(scan, now), readMarket(token), readTokenPositions(token, now)]);
      read = { proof, market, positions };
    } catch (e) {
      if (!(e instanceof ScanError)) throw e;
      const m = SCAN_ERRORS[e.code];
      problem = { ...m, retry: e.code === "rpc_unavailable" };
    }
  }
  if (!scan || !read) return problem && <Problem {...problem} input={raw} />;
  const token = getAddress(scan.address);
  const symbol = scan.symbol.value;
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  return (
    <ProofCard
      scan={scan}
      {...read}
      origin={await origin()}
      now={now}
      vault={vaultOrNull()}
      ticker={
        symbol && (
          <Suspense fallback={null}>
            <Ticker symbol={symbol} address={token} />
          </Suspense>
        )
      }
      dev={
        read.proof.status.state === "not_locked" && (
          <Suspense fallback={<DevPending />}>
            <Dev token={token} symbol={symbol ?? "this coin"} supply={supply} />
          </Suspense>
        )
      }
    />
  );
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
