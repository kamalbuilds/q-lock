import { ArrowSquareOut, Lightning, ShieldCheck, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import type { Market } from "@/lib/market";
import { PINKLOCK } from "@/lib/pinklock";
import type { TokenScan } from "@/lib/scan";
import { explorerUrl, okxBuyUrl, okxTokenUrl, shortAddress, txUrl } from "./address";
import { PositionLine } from "./board";
import { CopyButton } from "./copy";
import { Countdown, TimeLeft } from "./countdown";
import { fmtAmount, fmtChange, fmtDate, fmtPercent, fmtPrice, fmtTime, fmtUsd, NONE } from "./format";
import { KeyChip } from "./key-chip";
import { isoOf, kindOf, MIN_DAYS, MIN_PERCENT, percentOf } from "./proof";
import { postUrl, shareText } from "./share";
import { SharePanel } from "./share-panel";
import { SupplyBar, SupplyLegend } from "./supply-bar";
import { LockedToken, TokenIcon, type LockKind } from "./token-icon";
import type { LockView, PositionRow, Proof } from "./vault-data";
import { VaultLine } from "./vault-line";

const DAY = 86_400;

function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-ink-2 hover:text-ink" href={href} target="_blank" rel="noopener noreferrer">
      {children} <ArrowSquareOut size={14} aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

const every = (sec: number) => (sec % DAY === 0 ? (sec === DAY ? "day" : `${sec / DAY} days`) : `${Math.round(sec / 3600)} hours`);

function Terms({ v }: { v: LockView }) {
  if (v.pq)
    return v.permanent ? (
      <>Nobody. This lock never opens.</>
    ) : (
      <>
        Only the locker&apos;s post-quantum key, after the date{v.pq.dual ? ", plus a second signature from a different kind of post-quantum key" : ""}. <span className="text-ink-2">A stolen wallet key cannot open it.</span>
      </>
    );
  const s = v.pink!.schedule;
  return (
    <>
      Whoever holds the wallet{" "}
      <a className="link font-mono text-[13px]" href={explorerUrl(v.pink!.owner)} target="_blank" rel="noopener noreferrer">
        {shortAddress(v.pink!.owner)}
      </a>
      .{" "}
      <span className="text-ink-2">
        {"everySec" in s ? `${s.firstBps / 100}% opens on ${fmtDate(isoOf(s.opens))}, then ${s.eachBps / 100}% every ${every(s.everySec)} until ${fmtDate(isoOf(s.fullBy))}.` : `All of it opens on ${fmtDate(isoOf(s.opens))}.`}
      </span>
    </>
  );
}

/** The lock as a post, or null once it can be opened. */
function lockText(v: LockView, scan: TokenScan, now: bigint): string | null {
  if (v.released || !v.counted || (!v.permanent && v.unlockTime <= now)) return null;
  const token = { symbol: scan.symbol.value ?? shortAddress(scan.address), decimals: scan.decimals.value ?? 18, percent: percentOf(v.amount, BigInt(scan.totalSupply.value?.raw ?? 0)) };
  return shareText({ ...v, steps: !!v.pink && "everySec" in v.pink.schedule }, token);
}

function LockRow({ v, scan, now, vault, url, price }: { v: LockView; scan: TokenScan; now: bigint; vault: string | null; url: string; price: number | null }) {
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const decimals = scan.decimals.value ?? 18;
  const pct = percentOf(v.amount, supply);
  const text = lockText(v, scan, now);
  const usd = price !== null ? price * Number(v.amount) * 10 ** -decimals : null;
  return (
    <li className="p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div>
          <p className="text-xl font-bold">
            {fmtAmount(v.amount, decimals)} {scan.symbol.value ?? ""}
          </p>
          <p className="text-sm text-ink-2">
            {pct < 0.01 && v.amount > 0n ? "under 0.01%" : fmtPercent(pct)} of supply{usd !== null && ` · ${fmtUsd(usd)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <KeyChip quantum={!!v.pq} />
          <span className="chip">{v.locker}</span>
          {v.pq?.ours && <span className="chip">By the Q-Lock team</span>}
        </div>
      </div>
      {v.skip && <p className="mt-3 text-sm text-warn">Not counted. {v.skip}</p>}
      <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm leading-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div>
          <dt className="text-ink-2">Unlocks</dt>
          <dd className="mt-0.5 font-semibold">
            {v.permanent ? (
              "Never"
            ) : (
              <>
                {fmtDate(isoOf(v.unlockTime))}
                <span className="font-normal text-ink-2">
                  {" · "}
                  <TimeLeft until={Number(v.unlockTime)} />
                </span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-ink-2">Who can open it</dt>
          <dd className="mt-0.5">
            <Terms v={v} />
          </dd>
        </div>
        {v.pq && (
          <div className="sm:col-span-2">
            <dt className="text-ink-2">Post-quantum key fingerprint</dt>
            <dd className="mt-0.5 flex items-center gap-1">
              <span className="min-w-0 font-mono text-[13px] break-all">{v.pq.hash}</span>
              <CopyButton text={v.pq.hash} what="Fingerprint" />
            </dd>
          </div>
        )}
      </dl>
      <div className="mt-2 flex flex-wrap gap-x-4">
        {v.tx && <Out href={txUrl(v.tx)}>Lock transaction</Out>}
        {v.pq && vault && <Out href={explorerUrl(vault)}>Vault contract</Out>}
        {v.pink && <Out href={explorerUrl(PINKLOCK)}>PinkLock contract</Out>}
        {text && <Out href={postUrl(text, url)}>Post this lock</Out>}
      </div>
    </li>
  );
}

function MarketStrip({ m }: { m: Market | null }) {
  const cells: [string, string, string?][] = [
    ["Price", fmtPrice(m?.priceUsd ?? null)],
    ["24h", fmtChange(m?.change24h ?? null), (m?.change24h ?? 0) > 0 ? "text-up" : (m?.change24h ?? 0) < 0 ? "text-down" : undefined],
    m?.fdvUsd && m.marketCapUsd === null ? ["FDV", fmtUsd(m.fdvUsd)] : ["Market cap", fmtUsd(m?.marketCapUsd ?? null)],
    ["Liquidity", fmtUsd(m?.liquidityUsd ?? null)],
    ["24h volume", fmtUsd(m?.volume24hUsd ?? null)],
  ];
  if (m?.holders) cells.push(["Holders", m.holders.toLocaleString("en-US")]);
  if (m?.top10Percent) cells.push(["Top 10 hold", fmtPercent(m.top10Percent)]);
  return (
    <dl className="grid grid-cols-3 gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-6">
      {cells.map(([k, v, c]) => (
        <div key={k}>
          <dt className="text-[13px] leading-5 text-ink-2">{k}</dt>
          <dd className={`text-base leading-6 font-bold ${c ?? ""}`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The verdict in a trader's words: headline, then what it means. */
function verdict(p: Proof, tag: string): { head: string; text: string } {
  const s = p.status;
  if (s.state === "unavailable") return { head: "Could not read the locks", text: `${s.reason} Until a lock shows here, treat the dev as free to sell.` };
  if (s.state === "not_locked") return s.note ? { head: `Under ${MIN_PERCENT}% locked`, text: `${s.note} The rest can move.` } : { head: "No lock found", text: `Nothing in Q-Lock or PinkLock stops the dev from selling ${tag}.` };
  const until = s.unlocksAt === null ? "for good" : `until ${fmtDate(s.unlocksAt)}`;
  const mixed = p.quantumPercent > 0 && p.quantumPercent < s.lockedPercent;
  const key = kindOf(s.lockedPercent, p.quantumPercent) === "quantum" ? "Only a post-quantum key opens it. A stolen wallet key does not." : "An ordinary wallet key opens it, so the lock is as safe as that wallet.";
  return { head: `${fmtPercent(s.lockedPercent)} locked`, text: `${s.unlocksAt === null ? "Locked for good." : `Nobody can sell this part ${until}.`} ${mixed ? "Some of it opens with a post-quantum key, some with a wallet key." : key}` };
}

export function ProofCard({ scan, proof, market, positions, origin, now, vault }: { scan: TokenScan; proof: Proof; market: Market | null; positions: PositionRow[]; origin: string; now: bigint; vault: string | null }) {
  const { address } = scan;
  const symbol = scan.symbol.value;
  const tag = symbol ? `$${symbol}` : shortAddress(address);
  const { status } = proof;
  const url = `${origin}/t/${address}`;
  const image = `/t/${address}/opengraph-image`;
  const percent = proof.judgement?.percent ?? 0;
  const kind: LockKind = status.state === "unavailable" ? "unknown" : kindOf(percent, proof.quantumPercent);
  const locked = status.state === "locked" || status.state === "partly_locked";
  const { head, text } = verdict(proof, tag);
  const chips = (
    <>
      {proof.quantumPercent > 0 && <KeyChip quantum />}
      {percent > proof.quantumPercent && <KeyChip quantum={false} />}
    </>
  );
  const counted = proof.locks.filter((l) => !l.skip);
  const others = proof.locks.filter((l) => l.skip);
  const total = proof.judgement?.counted ?? 0;
  const ask = `Dev of ${tag}: holders cannot see a lock on your supply. Lock it with Q-Lock so everyone can check.`;
  const post = proof.locks.map((v) => lockText(v, scan, now)).find((t) => t !== null) ?? `${tag} on X Layer: ${head.toLowerCase()}. Checked on Q-Lock.`;
  const row = (v: LockView) => <LockRow key={v.key} v={v} scan={scan} now={now} vault={vault} url={url} price={market?.priceUsd ?? null} />;

  return (
    <article aria-labelledby="token-title">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <TokenIcon address={address} symbol={symbol} size={52} eager />
          <div className="min-w-0">
            <h1 id="token-title" className="truncate text-2xl leading-8 font-extrabold tracking-[-0.02em]">
              {symbol ?? scan.name.value ?? shortAddress(address)}
            </h1>
            <p className="flex items-center gap-1 text-sm text-ink-2">
              {scan.name.value && symbol && <span className="mr-1 max-w-36 truncate">{scan.name.value}</span>}
              <a className="inline-flex min-h-11 items-center font-mono text-[13px] hover:text-ink" href={explorerUrl(address)} target="_blank" rel="noopener noreferrer" aria-label={`Contract ${address}, opens the explorer`}>
                {shortAddress(address)}
              </a>
              <CopyButton text={address} what="Address" />
              <span className="chip ml-1 max-sm:hidden">X Layer</span>
            </p>
          </div>
        </div>
        <MarketStrip m={market} />
      </header>

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_368px]">
        <div className="grid gap-4">
          <section aria-labelledby="verdict" className="panel p-4 md:p-8">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-8">
              <div className="flex items-end gap-4">
                <span className="sm:hidden">
                  <LockedToken address={address} symbol={symbol} kind={kind} state={status.state} size={88} />
                </span>
                <span className="hidden sm:block">
                  <LockedToken address={address} symbol={symbol} kind={kind} state={status.state} size={156} />
                </span>
                {locked && (
                  <span className="flex flex-col items-start gap-2 pb-1 sm:hidden">
                    {chips}
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                {locked && (
                  <span className="mb-3 hidden gap-2 sm:flex">
                    {chips}
                  </span>
                )}
                <h2 id="verdict" className={`text-[44px] leading-[1.05] font-extrabold tracking-[-0.03em] md:text-[64px] ${kind === "quantum" ? "text-ice" : kind === "none" ? "text-down" : ""}`}>
                  {head}
                </h2>
                <p className="mt-3 max-w-lg text-base leading-6 text-ink-2 ">{text}</p>
              </div>
            </div>

            {status.state !== "unavailable" && (
              <div className="mt-6 grid gap-3">
                <SupplyBar quantum={proof.quantumPercent} wallet={percent - proof.quantumPercent} tall />
                <SupplyLegend quantum={proof.quantumPercent} wallet={percent - proof.quantumPercent} />
              </div>
            )}

            {proof.judgement?.nearest != null && locked && (
              <div className="mt-6">
                <p className="mb-2 text-sm text-ink-2">{total > 1 ? "First unlock in" : "Unlocks in"}</p>
                <Countdown until={Number(proof.judgement.nearest)} />
              </div>
            )}

            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              {locked ? (
                <a className="btn btn-primary" href={okxBuyUrl(address)} target="_blank" rel="noopener noreferrer">
                  <Lightning size={18} weight="fill" aria-hidden="true" /> Buy on OKX DEX
                </a>
              ) : (
                <a className="btn btn-primary" href={postUrl(ask, url)} target="_blank" rel="noopener noreferrer">
                  Ask the dev to lock
                </a>
              )}
              <a className="btn btn-secondary" href={okxTokenUrl(address)} target="_blank" rel="noopener noreferrer">
                Chart on OKX <ArrowSquareOut size={16} aria-hidden="true" />
              </a>
            </div>
          </section>

          {proof.notes.length > 0 && status.state !== "unavailable" && (
            <p role="status" className="flex items-start gap-3 rounded-panel border border-warn/40 p-4 text-sm leading-5">
              <WarningCircle size={20} className="shrink-0 text-warn" aria-hidden="true" />
              {proof.notes.join(" ")} The share above is a minimum: locks held there are missing from it. Check again in a minute.
            </p>
          )}

          {counted.length > 0 && (
            <section aria-labelledby="locks">
              <h2 id="locks" className="mt-4 mb-3 text-xl font-bold">
                {total === 1 ? "The lock" : `${total} locks`}
                {total > counted.length && <span className="ml-2 text-sm font-normal text-ink-2">newest {counted.length} listed, all counted above</span>}
              </h2>
              <ul className="panel divide-y divide-line">{counted.map(row)}</ul>
            </section>
          )}
          {positions.length > 0 && (
            <section aria-labelledby="lp">
              <h2 id="lp" className="mt-4 mb-3 text-xl font-bold">
                Locked liquidity
              </h2>
              <ul className="panel divide-y divide-line overflow-hidden">
                {positions.map((p) => (
                  <PositionLine key={p.key} p={p} />
                ))}
              </ul>
            </section>
          )}
          {others.length > 0 && (
            <details className="panel group">
              <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-semibold md:px-6">Locks left out of the total ({proof.skipped}){proof.skipped > others.length && `, newest ${others.length} listed`}</summary>
              <ul className="divide-y divide-line border-t border-line">{others.map(row)}</ul>
            </details>
          )}
        </div>

        <div className="grid gap-4">
          <SharePanel text={locked ? post : ask} url={url} image={image} file={`q-lock-${symbol ?? address}.png`} title={locked ? "Share the proof" : "Share what you found"} lead={false} />
          {!locked && status.state !== "unavailable" && (
            <section className="panel p-4 md:p-6">
              <h2 className="text-base font-bold">Are you the dev?</h2>
              <p className="mt-1 text-sm leading-5 text-ink-2">Lock {symbol ? `${symbol} ` : ""}supply or liquidity and this page turns into your proof.</p>
              <a className="btn btn-secondary btn-sm mt-3 w-full" href={`/lock?token=${address}`}>
                <ShieldCheck size={18} weight="fill" className="text-ice" aria-hidden="true" /> Quantum-Lock it
              </a>
            </section>
          )}
          <section className="panel p-4 text-sm leading-5 text-ink-2 md:p-6">
            <h2 className="text-base font-bold text-ink">Check it yourself</h2>
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
              <dt>Total supply</dt>
              <dd className="text-right font-semibold text-ink">{scan.totalSupply.value && scan.decimals.value !== null ? fmtAmount(BigInt(scan.totalSupply.value.raw), scan.decimals.value) : NONE}</dd>
              <dt>Read at block</dt>
              <dd className="text-right font-mono text-[13px] text-ink">{scan.block.toLocaleString("en-US")}</dd>
              <dt>Read at</dt>
              <dd className="text-right text-ink">
                {fmtDate(scan.scannedAt)}, {fmtTime(scan.scannedAt)}
              </dd>
              {market && (
                <>
                  <dt>Market data</dt>
                  <dd className="text-right text-ink">{market.source}</dd>
                </>
              )}
            </dl>
            <p className="mt-3">
              A lock counts when it holds {MIN_PERCENT}% or more of supply for {MIN_DAYS} days or longer.
            </p>
            {vault && <VaultLine vault={vault} />}
          </section>
        </div>
      </div>
    </article>
  );
}

export function ProofSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <p className="sr-only">Reading the locks on X Layer</p>
      <div className="flex items-center gap-3">
        <div className="skeleton h-13 w-13 rounded-panel" />
        <div>
          <div className="skeleton h-6 w-32" />
          <div className="skeleton mt-2 h-4 w-44" />
        </div>
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_368px]">
        <div className="skeleton h-112 rounded-panel" />
        <div className="skeleton h-96 rounded-panel" />
      </div>
    </div>
  );
}
