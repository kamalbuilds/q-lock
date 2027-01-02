import { ArrowSquareOut, Lightning, ShieldCheck, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import type { Market } from "@/lib/market";
import { PINKLOCK } from "@/lib/pinklock";
import type { TokenScan } from "@/lib/scan";
import { explorerUrl, okxBuyUrl, okxTokenUrl, shortAddress, txUrl } from "./address";
import { PositionLine } from "./board";
import { CopyButton } from "./copy";
import { Countdown, TimeLeft } from "./countdown";
import { PriceChart } from "./chart";
import { fmtAge, fmtAmount, fmtChange, fmtDate, fmtPercent, fmtPrice, fmtTime, fmtUsd, NONE, toneOf } from "./format";
import { KeyChip } from "./key-chip";
import { isoOf, kindOf, MIN_DAYS, MIN_PERCENT, percentOf } from "./proof";
import { postUrl, shareText } from "./share";
import { ShareButton } from "./share-button";
import { SharePanel } from "./share-panel";
import { SupplyBar, SupplyLegend } from "./supply-bar";
import { Tabs } from "./tabs";
import { LockedToken, TokenIcon, type LockKind } from "./token-icon";
import { Trades } from "./trades";
import type { LockView, PositionRow, Proof } from "./vault-data";
import { VaultLine } from "./vault-line";

const DAY = 86_400;

function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="inline-flex min-h-11 items-center gap-1 text-xs text-ink-2 hover:text-ink lg:min-h-6" href={href} target="_blank" rel="noopener noreferrer">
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
      <a className="link hit font-mono text-xs" href={explorerUrl(v.pink!.owner)} target="_blank" rel="noopener noreferrer">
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

const LCOLS = "lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,1.9fr)_96px] lg:gap-x-6";

function LockRow({ v, scan, now, url, price }: { v: LockView; scan: TokenScan; now: bigint; url: string; price: number | null }) {
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const decimals = scan.decimals.value ?? 18;
  const pct = percentOf(v.amount, supply);
  const text = lockText(v, scan, now);
  const usd = price !== null ? price * Number(v.amount) * 10 ** -decimals : null;
  return (
    <li className={`gut grid gap-3 border-b border-line py-4 ${LCOLS}`}>
      <div>
        <p className="text-base leading-5 font-semibold">{fmtAmount(v.amount, decimals)}</p>
        <p className="mt-1 text-xs leading-4 text-ink-3">
          {pct < 0.01 && v.amount > 0n ? "under 0.01%" : fmtPercent(pct)} of supply{usd !== null && `, ${fmtUsd(usd)}`}
        </p>
        <p className="mt-2 flex flex-wrap gap-1">
          <KeyChip quantum={!!v.pq} />
          <span className="chip">{v.locker}</span>
          {v.pq?.ours && <span className="chip">By the Q-Lock team</span>}
        </p>
      </div>
      <div>
        <p className="leading-5">{v.permanent ? "Never opens" : fmtDate(isoOf(v.unlockTime))}</p>
        <p className="mt-1 text-xs leading-4 text-ink-3">
          {!v.permanent && (
            <>
              in <TimeLeft until={Number(v.unlockTime)} />
            </>
          )}
          {v.madeAt !== null && `${v.permanent ? "Made" : ", made"} ${fmtDate(isoOf(v.madeAt))}`}
        </p>
      </div>
      <div className="min-w-0 leading-5">
        <Terms v={v} />
        {v.skip && <p className="mt-1 text-warn">Not counted. {v.skip}</p>}
        {v.pq && (
          <p className="mt-1 flex items-center gap-1 text-xs text-ink-3">
            Key <span className="min-w-0 truncate font-mono">{v.pq.hash}</span> <CopyButton text={v.pq.hash} what="Key fingerprint" />
          </p>
        )}
      </div>
      <div className="flex gap-4 lg:flex-col lg:items-end lg:gap-0">
        {v.tx && <Out href={txUrl(v.tx)}>Transaction</Out>}
        {v.pink && <Out href={explorerUrl(PINKLOCK)}>PinkLock</Out>}
        {text && <Out href={postUrl(text, url)}>Post</Out>}
      </div>
    </li>
  );
}

/** Price, then the numbers beside it, in the order OKX shows them. */
function MarketStrip({ m, age }: { m: Market | null; age: number | null }) {
  const cells: [string, string, string?, boolean?][] = [
    m?.fdvUsd && m.marketCapUsd === null ? ["FDV", fmtUsd(m.fdvUsd), "text-warn"] : ["Market cap", fmtUsd(m?.marketCapUsd ?? null), "text-warn"],
    ["Liquidity", fmtUsd(m?.liquidityUsd ?? null)],
    ["24h volume", fmtUsd(m?.volume24hUsd ?? null)],
    ["1h", fmtChange(m?.change1h ?? null), toneOf(m?.change1h)],
  ];
  if (m?.holders) cells.push(["Holders", m.holders.toLocaleString("en-US")]);
  if (age !== null) cells.push(["Age", fmtAge(age), undefined, true]);
  if (m) cells.push(["Source", m.source, undefined, true]);
  return (
    <dl className="stat flex gap-6 overflow-x-auto [scrollbar-width:none] xl:gap-8">
      {/* a phone has the age beside the address and the source over the chart */}
      {cells.map(([k, v, c, wide]) => (
        <div key={k} className={wide ? "max-sm:hidden" : undefined}>
          <dt>{k}</dt>
          <dd className={c}>{v}</dd>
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
  if (p.quantumPercent > 0 && p.quantumPercent < s.lockedPercent) {
    const from = (at: bigint | null, then: string) => (at === null ? "never opens" : `${then} ${fmtDate(isoOf(at))}`);
    return {
      head: `${fmtPercent(s.lockedPercent)} locked`,
      text: `${fmtPercent(s.lockedPercent - p.quantumPercent)} ${from(p.opens.wallet, "opens with a wallet key from")}. ${fmtPercent(p.quantumPercent)} ${from(p.opens.quantum, "needs a post-quantum key file and stays shut until")}.`,
    };
  }
  const key = kindOf(s.lockedPercent, p.quantumPercent) === "quantum" ? "Only a post-quantum key opens it. A stolen wallet key does not." : "An ordinary wallet key opens it, so the lock is as safe as that wallet.";
  return { head: `${fmtPercent(s.lockedPercent)} locked`, text: `${s.unlocksAt === null ? "Locked for good." : `Nobody can sell this part ${until}.`} ${key}` };
}

/** Who holds the coin, only what the market source reports. */
function Holders({ m }: { m: Market | null }) {
  const cells: [string, string][] = [];
  if (m?.top10Percent) cells.push(["Top 10 wallets", fmtPercent(m.top10Percent)]);
  if (m?.devPercent != null) cells.push(["Dev wallet", fmtPercent(m.devPercent)]);
  if (m?.holders) cells.push(["Holders", m.holders.toLocaleString("en-US")]);
  if (!cells.length) return null;
  return (
    <dl className="stat grid grid-cols-3 gap-4 border-t border-line p-4 xl:px-6">
      {cells.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

type Props = { scan: TokenScan; proof: Proof; market: Market | null; positions: PositionRow[]; openedAt: number | null; origin: string; now: bigint; vault: string | null };

export function ProofCard({ scan, proof, market, positions, openedAt, origin, now, vault }: Props) {
  const { address } = scan;
  const symbol = scan.symbol.value;
  const name = symbol ?? scan.name.value ?? shortAddress(address);
  const tag = symbol ? `$${symbol}` : shortAddress(address);
  const { status } = proof;
  const url = `${origin}/t/${address}`;
  const percent = proof.judgement?.percent ?? 0;
  const kind: LockKind = status.state === "unavailable" ? "unknown" : kindOf(percent, proof.quantumPercent);
  const locked = status.state === "locked" || status.state === "partly_locked";
  const { head, text } = verdict(proof, tag);
  const counted = proof.locks.filter((l) => !l.skip);
  const others = proof.locks.filter((l) => l.skip);
  const total = proof.judgement?.counted ?? 0;
  const ask = `Dev of ${tag}: holders cannot see a lock on your supply. Lock it with Q-Lock so everyone can check.`;
  const post = locked ? (proof.locks.map((v) => lockText(v, scan, now)).find((t) => t !== null) ?? `${tag} on X Layer: ${head.toLowerCase()}. Checked on Q-Lock.`) : ask;
  const row = (v: LockView) => <LockRow key={v.key} v={v} scan={scan} now={now} url={url} price={market?.priceUsd ?? null} />;
  const age = openedAt === null ? null : Number(now) - openedAt;
  const marks = counted.flatMap((l) => (l.madeAt === null ? [] : [{ at: Number(l.madeAt), quantum: !!l.pq }]));
  const buy = (
    <a className="btn btn-buy btn-lg w-full" href={okxBuyUrl(address)} target="_blank" rel="noopener noreferrer">
      <Lightning size={16} weight="fill" aria-hidden="true" /> Buy on OKX DEX
    </a>
  );

  const locksPanel = (
    <>
      {proof.notes.length > 0 && status.state !== "unavailable" && (
        <p role="status" className="gut flex items-start gap-2 border-b border-line py-3 text-ink-2">
          <WarningCircle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
          {proof.notes.join(" ")} The share shown is a minimum: locks held there are missing from it. Check again in a minute.
        </p>
      )}
      {counted.length > 0 ? (
        <>
          <div aria-hidden="true" className={`gut hidden h-10 items-center border-b border-line text-xs text-ink-3 lg:grid ${LCOLS}`}>
            <span>Amount</span>
            <span>Unlocks</span>
            <span>Who can open it</span>
            <span />
          </div>
          <ul>{counted.map(row)}</ul>
          {total > counted.length && <p className="gut border-b border-line py-3 text-xs text-ink-3">Newest {counted.length} of {total} locks listed. All of them are in the share above.</p>}
        </>
      ) : (
        <div className="gut flex flex-col items-center border-b border-line py-12 text-center">
          <p className="text-base font-semibold">{head}</p>
          <p className="mt-1 max-w-md text-ink-2">A lock counts when it holds {MIN_PERCENT}% or more of supply for {MIN_DAYS} days or longer.</p>
          <a className="btn btn-tint mt-4" href={`/lock?token=${address}`}>
            <ShieldCheck size={16} weight="fill" aria-hidden="true" /> Are you the dev? Lock {symbol ?? "it"}
          </a>
        </div>
      )}
      {others.length > 0 && (
        <details>
          <summary className="gut min-h-11 cursor-pointer border-b border-line py-3 text-ink-2 hover:text-ink">
            Left out of the total ({proof.skipped}){proof.skipped > others.length && `, newest ${others.length} listed`}
          </summary>
          <ul>{others.map(row)}</ul>
        </details>
      )}
    </>
  );

  const facts: [string, ReactNode][] = [
    ["Token contract", <Address key="t" a={address} />],
    ["Total supply", scan.totalSupply.value && scan.decimals.value !== null ? fmtAmount(BigInt(scan.totalSupply.value.raw), scan.decimals.value) : NONE],
    ["Read at block", scan.block.toLocaleString("en-US")],
    ["Read at", `${fmtDate(scan.scannedAt)}, ${fmtTime(scan.scannedAt)}`],
    ["PinkLock contract", <Address key="p" a={PINKLOCK} />],
    ["Market data", market?.source ?? NONE],
  ];
  const tabs = [
    { id: "locks", label: "Locks", count: total, panel: locksPanel },
    { id: "trades", label: "Trades", panel: <Trades address={address} symbol={name} /> },
    ...(positions.length ? [{ id: "liquidity", label: "Locked liquidity", count: positions.length, panel: <ul>{positions.map((p) => <PositionLine key={p.key} p={p} />)}</ul> }] : []),
    {
      id: "verify",
      label: "Verify",
      panel: (
        <div className="gut py-4">
          <dl className="grid max-w-xl grid-cols-[160px_minmax(0,1fr)] gap-y-1">
            {facts.map(([k, v]) => (
              <div key={k} className="col-span-2 grid min-h-8 grid-cols-subgrid items-center">
                <dt className="text-ink-3">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {vault && <VaultLine vault={vault} />}
        </div>
      ),
    },
  ];

  return (
    <article aria-labelledby="token-title">
      <header className="gut flex min-h-18 flex-wrap items-center gap-x-10 gap-y-3 border-b border-line py-3">
        <div className="flex min-w-0 items-center gap-3 max-lg:flex-1">
          <TokenIcon address={address} symbol={symbol} size={40} eager />
          <div className="min-w-0">
            <h1 id="token-title" className="flex min-w-0 items-baseline gap-2 text-xl leading-6 font-bold">
              <span className="truncate">{name}</span>
              {scan.name.value && symbol && scan.name.value !== symbol && <span className="truncate text-sm font-normal text-ink-3 max-sm:hidden">{scan.name.value}</span>}
            </h1>
            <p className="mt-1 flex items-center gap-2 text-xs leading-4 text-ink-3">
              {age !== null && <span className="sm:hidden">{fmtAge(age)}</span>}
              <a className="hit font-mono hover:text-ink" href={explorerUrl(address)} target="_blank" rel="noopener noreferrer">
                {shortAddress(address)}
                <span className="sr-only"> (contract, opens the explorer)</span>
              </a>
              <span className="-my-1 inline-flex gap-1">
                <CopyButton text={address} what="Address" />
                <ShareButton className="icon-btn max-md:hidden" text={post} url={url} />
              </span>
            </p>
          </div>
        </div>
        <div className="shrink-0 text-right lg:text-left">
          <p className="text-xl leading-6 font-bold">{fmtPrice(market?.priceUsd ?? null)}</p>
          <p className={`mt-1 text-xs leading-4 ${toneOf(market?.change24h)}`}>{fmtChange(market?.change24h ?? null)} (24h)</p>
        </div>
        <div className="max-lg:w-full max-lg:min-w-0">
          <MarketStrip m={market} age={age} />
        </div>
      </header>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr]">
        <section aria-labelledby="verdict" className="border-b border-line p-4 lg:col-start-2 lg:row-start-1 lg:border-l xl:p-6">
          <div className="flex items-center gap-4">
            <LockedToken address={address} symbol={symbol} kind={kind} state={status.state} size={64} />
            <div className="min-w-0">
              <h2 id="verdict" className={`leading-9 font-bold tracking-[-0.02em] ${head.length > 14 ? "text-2xl !leading-7" : "text-[32px]"} ${kind === "quantum" ? "text-ice" : kind === "none" ? "text-down" : ""}`}>
                {head}
              </h2>
              {locked && (
                <p className="mt-2 flex flex-wrap gap-1">
                  {[kind === "quantum", kind !== "quantum"].map((q) => (q ? proof.quantumPercent > 0 : percent > proof.quantumPercent) && <KeyChip key={String(q)} quantum={q} />)}
                </p>
              )}
            </div>
          </div>
          <p className="mt-3 text-ink-2">
            {text}
            {market?.devPercent != null && <span className="text-ink"> The dev wallet still holds {fmtPercent(market.devPercent)}.</span>}
          </p>
          {status.state !== "unavailable" && (
            <div className="mt-4 grid gap-2">
              <SupplyBar quantum={proof.quantumPercent} wallet={percent - proof.quantumPercent} tall />
              <SupplyLegend quantum={proof.quantumPercent} wallet={percent - proof.quantumPercent} />
            </div>
          )}
          {proof.judgement?.nearest != null && locked && (
            <div className="mt-4">
              <p className="mb-2 text-xs text-ink-3">{total > 1 ? "First unlock in" : "Unlocks in"}</p>
              <Countdown until={Number(proof.judgement.nearest)} />
            </div>
          )}
          <div className="mt-4 grid gap-2 max-md:hidden">
            {buy}
            {!locked && status.state !== "unavailable" && (
              <a className="btn btn-secondary btn-lg w-full" href={postUrl(ask, url)} target="_blank" rel="noopener noreferrer">
                Ask the dev to lock
              </a>
            )}
          </div>
        </section>

        <div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <PriceChart address={address} symbol={name} ageSec={age} marks={marks} />
          <Tabs
            label={`${name} details`}
            tabs={tabs}
            side={
              <a className="inline-flex min-h-11 shrink-0 items-center gap-1 text-xs text-ink-3 hover:text-ink max-sm:hidden" href={okxTokenUrl(address)} target="_blank" rel="noopener noreferrer">
                Open on OKX <ArrowSquareOut size={14} aria-hidden="true" />
              </a>
            }
          />
        </div>

        <aside aria-label="Holders and sharing" className="lg:col-start-2 lg:row-start-2 lg:border-l lg:border-line">
          <div className="-mt-px">
            <Holders m={market} />
          </div>
          <div className="border-t border-line">
            <SharePanel text={post} url={url} image={`/t/${address}/opengraph-image`} file={`q-lock-${symbol ?? address}.png`} title={locked ? "Share the proof" : "Share what you found"} />
          </div>
          {!locked && status.state !== "unavailable" && (
            <section className="border-t border-line p-4 xl:px-6">
              <h2 className="font-semibold">Are you the dev?</h2>
              <p className="mt-1 text-ink-2">Lock {symbol ? `${symbol} ` : ""}supply or liquidity and this page turns into your proof.</p>
              <a className="btn btn-tint mt-3 w-full" href={`/lock?token=${address}`}>
                <ShieldCheck size={16} weight="fill" aria-hidden="true" /> Quantum-Lock it
              </a>
            </section>
          )}
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-[1fr_auto] gap-2 border-t border-line bg-ground p-2 pb-[calc(8px+env(safe-area-inset-bottom))] md:hidden">
        {buy}
        <ShareButton className="btn btn-secondary btn-lg" text={post} url={url} label="Share" />
      </div>
    </article>
  );
}

const Address = ({ a }: { a: string }) => (
  <span className="flex items-center gap-1">
    <a className="link hit font-mono text-xs" href={explorerUrl(a)} target="_blank" rel="noopener noreferrer">
      {shortAddress(a)}
      <span className="sr-only"> (opens the explorer)</span>
    </a>
    <CopyButton text={a} what="Address" />
  </span>
);

export function ProofSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <p className="sr-only">Reading the locks on X Layer</p>
      <div className="gut flex h-18 items-center gap-3 border-b border-line">
        <div className="skeleton h-10 w-10" />
        <div className="grid gap-2">
          <div className="skeleton h-4 w-28" />
          <div className="skeleton h-3 w-36" />
        </div>
        <div className="skeleton ml-auto h-6 w-24 lg:ml-10" />
      </div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="p-4 lg:order-2 lg:border-l lg:border-line xl:p-6">
          <div className="skeleton h-64" />
        </div>
        <div className="p-4">
          <div className="skeleton h-110" />
        </div>
      </div>
    </div>
  );
}
