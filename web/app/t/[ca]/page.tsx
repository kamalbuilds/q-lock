import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import Link from "next/link";
import { cache, Suspense, type ReactNode } from "react";
import { WarningCircle } from "@phosphor-icons/react/dist/ssr";
import { getAddress, type Address } from "viem";
import { readMarket, sameTicker, type Market } from "@/lib/market";
import { ScanError, scanToken, type TokenScan } from "@/lib/scan";
import { NFT_MANAGERS } from "@/lib/vault/config";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { TokenIcon } from "../../components/token-icon";
import { fmtDate, fmtPercent, fmtUsd } from "../../components/format";
import { SiteFooter, SiteHeader } from "../../components/header";
import { isoOf, nowSec } from "../../components/proof";
import { DevAnswer, DevPending, LaunchLine, Lead, NotByLaunch, panelOf, ProofCard, ProofSkeleton, type Launch } from "../../components/proof-card";
import { askText, noLockText, untilWords } from "../../components/share";
import { SharePanel } from "../../components/share-panel";
import { LOCKERS, vaultOpen } from "../../components/vault-note";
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
    const { status, notes, judgement } = await proofOnce(scan, now);
    const tag = scan.symbol.value ? `$${scan.symbol.value}` : shortAddress(d.address);
    const title =
      status.state === "locked" || status.state === "partly_locked" ? `${tag}: ${notes.length ? "at least " : ""}${fmtPercent(status.lockedPercent)} of supply locked ${untilWords(judgement!.nearest, judgement!.parts)}` : status.state === "not_locked" ? `${tag}: ${status.soon ? `${fmtPercent(status.soon.percent)} opens ${fmtDate(isoOf(status.soon.at))}` : status.note ? "under 1% of supply locked" : "no supply lock found"}` : tag;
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

function Problem({ title, text, input, retry, checked }: { title: string; text: string; input: string; retry?: boolean; /** the address that was asked about */ checked?: string }) {
  return (
    <section role="alert" className="gut mx-auto flex max-w-md flex-col items-center py-16 text-center">
      <WarningCircle size={32} className="text-warn" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-bold">{title}</h1>
      {checked && <p className="mt-2 font-mono text-xs break-all text-ink-2">{checked}</p>}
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
  const others = await sameTicker(symbol, address);
  return others?.length ? (
    <details className="mt-1 text-sm leading-5">
      <summary className="cursor-pointer text-warn underline decoration-warn/40 underline-offset-4">{others.length === 1 ? "1 other coin uses" : `${others.length} other coins use`} this ticker</summary>
      <ul className="mt-2 grid max-w-md gap-1">
        {others.map((t) => (
          <li key={t.address} className="flex min-h-11 items-center gap-3 rounded-control bg-panel px-3 md:min-h-9">
            <TokenIcon address={t.address} symbol={t.symbol} size={20} />
            <Link href={`/t/${t.address}`} prefetch={false} className="link font-mono text-xs">
              {shortAddress(t.address)}
            </Link>
            <span className="ml-auto text-ink-2">{fmtUsd(t.liquidityUsd)} liquidity</span>
          </li>
        ))}
      </ul>
    </details>
  ) : null;
}

/** The launch wallet and its balance at the page's block, once per request. The first look for a coin takes a few seconds. */
const launchOnce = cache(readDev);
/** A part of the page that waits for the launch wallet, and what stands there until then. */
const Launched = async ({ read, children }: { read: () => Promise<Launch | null>; children: (dev: Launch | null) => ReactNode }) => children(await read());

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
  let read: { proof: Proof; market: Market | null; positions: { rows: PositionRow[]; sure: boolean } } | null = null;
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
  if (!scan || !read) return problem && <Problem {...problem} input={raw} checked={d.ok ? d.address : undefined} />;
  const token = getAddress(scan.address);
  const symbol = scan.symbol.value;
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const noLock = read.proof.status.state === "not_locked";
  const name = symbol ?? "this coin";
  const { proof } = read;
  const site = await origin();
  const url = `${site}/t/${token}`;
  const tag = symbol ? `$${symbol}` : shortAddress(token);
  const launch = () => launchOnce(token, supply, BigInt(scan.block));
  const found = (dev: Launch | null) => (proof.status.state === "not_locked" ? noLockText({ tag, status: proof.status, lockers: LOCKERS, pool: proof.pools?.[0] ?? null, launch: dev && dev.percent }) : "");
  const panel = (dev: Launch | null) => <SharePanel {...panelOf(token, symbol, url)} text={found(dev)} title="Share what you found" />;
  return (
    <ProofCard
      scan={scan}
      {...read}
      origin={site}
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
        <Suspense fallback={noLock ? <DevPending /> : <p className="text-sm leading-5 text-ink-3">Reading the launch wallet</p>}>
          <Launched read={launch}>{(dev) => (noLock ? <DevAnswer token={token} symbol={name} dev={dev} /> : <LaunchLine dev={dev} lockers={proof.lockers} supply={supply} sure={!proof.notes.length} />)}</Launched>
        </Suspense>
      }
      lead={
        noLock && (
          <Suspense fallback={<div className="skeleton col-span-2 h-12" />}>
            <Launched read={launch}>{(dev) => <Lead dev={dev} ask={proof.status.state === "not_locked" ? askText(tag, proof.status, vaultOpen()) : ""} found={found(dev)} url={url} />}</Launched>
          </Suspense>
        )
      }
      panel={
        noLock && (
          <Suspense fallback={panel(null)}>
            <Launched read={launch}>{panel}</Launched>
          </Suspense>
        )
      }
      maker={(creator) => (
        <Suspense fallback={null}>
          <Launched read={launch}>{(dev) => dev && (dev.wallet === creator ? ", the launch wallet" : <span className="text-warn">, not the launch wallet</span>)}</Launched>
        </Suspense>
      )}
      stranger={
        proof.makers.length > 0 && (
          <Suspense fallback={null}>
            <Launched read={launch}>{(dev) => <NotByLaunch dev={dev} proof={proof} supply={supply} />}</Launched>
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
      <SiteFooter board={false} />
    </>
  );
}
