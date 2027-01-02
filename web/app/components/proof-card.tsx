import { ArrowSquareOut, Lightning, ShieldCheck, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import type { Market } from "@/lib/market";
import { PINKLOCK } from "@/lib/pinklock";
import type { TokenScan } from "@/lib/scan";
import { explorerUrl, okxBuyUrl, okxTokenUrl, shortAddress, txUrl } from "./address";
import { AskChain } from "./ask-chain";
import { PositionLine } from "./board";
import { CopyButton } from "./copy";
import { Countdown, TimeLeft } from "./countdown";
import { fmtAmount, fmtDate, fmtPercent, fmtTime, fmtUsd, NONE } from "./format";
import { KeyChip } from "./key-chip";
import { KeyCompare } from "./key-compare";
import { isoOf, kindOf, MIN_DAYS, MIN_PERCENT, percentOf } from "./proof";
import { postUrl, shareText } from "./share";
import { ShareButton } from "./share-button";
import { SharePanel } from "./share-panel";
import { SupplyBar, SupplyLegend } from "./supply-bar";
import { LockedToken, type LockKind } from "./token-icon";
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
        Only the dev&apos;s key file, after the date. <span className="text-ink-2">A stolen wallet cannot.</span>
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

/** The other half of "can the dev dump": what the locking wallet has outside the lock. Only what one wallet shows, and it says so. */
function heldText(p: Proof): string | null {
  if (!p.held) return null;
  const { percent, wallets } = p.held;
  const all = p.locks.filter((l) => !l.skip);
  // PinkLock records who owns a lock, the vault records who made it
  const who = wallets > 1 ? `The ${wallets} wallets behind these locks` : all.every((l) => l.pq) ? `The wallet that made ${all.length > 1 ? "these locks" : "this lock"}` : `The wallet that owns ${all.length > 1 ? "these locks" : "this lock"}`;
  return percent < 0.01 ? `${who} ${wallets > 1 ? "hold" : "holds"} nothing else of this coin.` : `${who} still ${wallets > 1 ? "hold" : "holds"} ${fmtPercent(percent)} unlocked.`;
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
    <li className={`grid gap-3 border-t border-line py-4 ${LCOLS}`}>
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
      </div>
      <div className="flex gap-4 lg:flex-col lg:items-end lg:gap-0">
        {v.tx && <Out href={txUrl(v.tx)}>Transaction</Out>}
        {v.pink && <Out href={explorerUrl(PINKLOCK)}>PinkLock</Out>}
        {text && <Out href={postUrl(text, url)}>Post</Out>}
      </div>
    </li>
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

/** How far along a lock is: from the day it was made, past today, to the day it opens. */
function Term({ made, opens, now }: { made: bigint; opens: bigint; now: bigint }) {
  const done = Math.min(100, Math.max(0, Number(((now - made) * 1000n) / (opens - made || 1n)) / 10));
  return (
    <div>
      <div aria-hidden="true" className="relative h-1.5 rounded-full bg-raised">
        <span className="absolute inset-y-0 left-0 rounded-full bg-line-strong" style={{ width: `${done}%` }} />
        <span className="absolute top-1/2 h-3.5 w-1 -translate-1/2 rounded-full bg-ink" style={{ left: `clamp(2px, ${done}%, 100% - 2px)` }} />
      </div>
      <p className="mt-2 flex justify-between text-xs leading-4 text-ink-3">
        <span>Locked {fmtDate(isoOf(made))}</span>
        <span>Opens {fmtDate(isoOf(opens))}</span>
      </p>
    </div>
  );
}

/** The thing that opens the lock, drawn. This is the part no market page has. */
function TheKey({ lock, token, symbol, part }: { lock: LockView; token: string; symbol: string; /** the share it holds, when other locks hold the rest */ part: string | null }) {
  if (!lock.pq) {
    return (
      <section aria-labelledby="key" className="rounded-panel bg-panel p-4 md:p-6">
        <h2 id="key" className="text-xl font-bold">
          {part ? `One wallet opens ${part}` : "One wallet opens this lock"}
        </h2>
        <p className="mt-1 max-w-xl text-ink-2">On the date, whoever controls the wallet below takes the tokens. That is the dev, or anyone who got hold of the dev&apos;s seed phrase.</p>
        <p className="mt-3">
          <Address a={lock.pink!.owner} full />
        </p>
        <div className="mt-6">
          <KeyCompare />
        </div>
        <div className="mt-6 md:flex md:items-center md:justify-between md:gap-6">
          <p className="text-ink-2">
            <strong className="block font-semibold text-ice">Are you the dev?</strong>A Q-Lock on {symbol} opens only with your key file. Whoever steals the wallet still cannot open it.
          </p>
          <a className="btn btn-primary max-md:mt-3 max-md:w-full" href={`/lock?token=${token}`}>
            <ShieldCheck size={16} weight="fill" aria-hidden="true" /> Lock with Q-Lock
          </a>
        </div>
      </section>
    );
  }
  const { signed, hash, dual } = lock.pq;
  return (
    <section aria-labelledby="key" className="rounded-panel bg-ice-panel p-4 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="key" className="text-xl font-bold text-ice">
          {lock.permanent ? `Nobody can open ${part ?? "this lock"}` : `A stolen wallet cannot open ${part ?? "this lock"}`}
        </h2>
      </div>
      <p className="mt-1 max-w-xl text-ink-2">
        {lock.permanent ? "This lock is permanent, so the vault refuses every release." : `It opens only with the dev's key file, and that kind of key is made to withstand quantum computers.${dual ? " The file holds two such keys, built on different mathematics, and both have to sign." : ""}`}
      </p>
      {signed && (
        <div className="mt-5">
          <AskChain signed={signed} />
        </div>
      )}
      {signed && (
        <div className="mt-6">
          <KeyCompare publicKey={signed.publicKey} name="This lock's key, the public half" />
        </div>
      )}
      <div className="mt-5">
        <div className="min-w-0">
          <h3 className="font-semibold">Fingerprint</h3>
          <p className="mt-1 font-mono text-xs leading-5 break-all text-ink-2">{hash}</p>
          <p className="mt-2 flex flex-wrap gap-2">
            <span className="-ml-1 inline-flex items-center text-xs text-ink-3">
              <CopyButton text={hash} what="Key fingerprint" /> Fingerprint
            </span>
            {signed && (
              <span className="inline-flex items-center text-xs text-ink-3">
                <CopyButton text={signed.publicKey} what="Public key" /> Whole public key
              </span>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}

type Props = { scan: TokenScan; proof: Proof; market: Market | null; positions: PositionRow[]; origin: string; now: bigint; vault: string | null };

export function ProofCard({ scan, proof, market, positions, origin, now, vault }: Props) {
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
  const held = locked ? heldText(proof) : null;
  const counted = proof.locks.filter((l) => !l.skip);
  const pinkOnly = counted.length > 0 && counted.every((l) => l.pink);
  const others = proof.locks.filter((l) => l.skip);
  const total = proof.judgement?.counted ?? 0;
  const ask = `Dev of ${tag}: holders cannot see a lock on your supply. Lock it with Q-Lock so everyone can check.`;
  const post = locked ? (proof.locks.map((v) => lockText(v, scan, now)).find((t) => t !== null) ?? `${tag} on X Layer: ${head.toLowerCase()}. Checked on Q-Lock.`) : ask;
  const price = market?.priceUsd ?? null;
  const worth = price !== null && scan.decimals.value !== null && proof.judgement ? price * Number(proof.judgement.locked) * 10 ** -scan.decimals.value : null;
  const row = (v: LockView) => <LockRow key={v.key} v={v} scan={scan} now={now} url={url} price={price} />;
  // the lock whose key is drawn: a post-quantum one when there is one, else the largest
  const main = counted.find((l) => l.pq) ?? [...counted].sort((a, b) => (a.amount > b.amount ? -1 : 1))[0];
  const only = total === 1 && main && !main.permanent && main.madeAt !== null ? main : null;
  const nearest = locked ? (proof.judgement?.nearest ?? null) : null;
  const buy = (
    <a className="btn btn-buy btn-lg w-full" href={okxBuyUrl(address)} target="_blank" rel="noopener noreferrer">
      <Lightning size={16} weight="fill" aria-hidden="true" /> Buy on OKX DEX
    </a>
  );

  const facts: [string, ReactNode][] = [
    ["Token contract", <Address key="t" a={address} />],
    ["Total supply", scan.totalSupply.value && scan.decimals.value !== null ? fmtAmount(BigInt(scan.totalSupply.value.raw), scan.decimals.value) : NONE],
    ["Read at", `Block ${scan.block.toLocaleString("en-US")}, ${fmtDate(scan.scannedAt)}, ${fmtTime(scan.scannedAt)}`],
    ...(proof.locks.some((l) => l.pink) ? [["PinkLock contract", <Address key="p" a={PINKLOCK} />] as [string, ReactNode]] : []),
    ...(market && worth !== null && worth >= 100 && locked ? [["Price used for value", market.source] as [string, ReactNode]] : []),
  ];

  return (
    <article aria-labelledby="token-title" className="page grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8 pt-6 pb-16 md:pt-10 lg:grid-cols-[minmax(0,1fr)_368px]">
      <div className="min-w-0">
        <div className="flex items-center gap-5 md:gap-8">
          <span className="md:hidden">
            <LockedToken address={address} symbol={symbol} kind={kind} state={status.state} size={84} />
          </span>
          <span className="max-md:hidden">
            <LockedToken address={address} symbol={symbol} kind={kind} state={status.state} size={152} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 id="token-title" className="flex min-w-0 items-baseline gap-2 text-xl leading-6 font-bold">
              <span className="truncate">{name}</span>
              {scan.name.value && symbol && scan.name.value !== symbol && <span className="truncate text-sm font-normal text-ink-3 max-sm:hidden">{scan.name.value}</span>}
            </h1>
            <p className="mt-1 flex items-center gap-1 text-xs leading-4 text-ink-3">
              <Address a={address} />
            </p>
            <p className={`mt-2 font-bold tracking-[-0.02em] ${locked ? "text-[40px] leading-11 md:text-[64px] md:leading-16" : "text-[28px] leading-8 md:text-[40px] md:leading-11"} ${kind === "quantum" ? "text-ice" : kind === "none" ? "text-down" : ""}`}>{head}</p>
            {locked && (
              <p className="mt-3 flex flex-wrap gap-1">
                {pinkOnly && <span className="chip chip-wallet">On PinkLock</span>}
                {[true, false].map((q) => (q ? proof.quantumPercent > 0 : percent > proof.quantumPercent) && <KeyChip key={String(q)} quantum={q} share={proof.quantumPercent > 0 && percent > proof.quantumPercent ? (q ? proof.quantumPercent : percent - proof.quantumPercent) : undefined} />)}
              </p>
            )}
          </div>
        </div>
        <p className="mt-5 max-w-2xl text-base leading-6 text-ink-2">{text}</p>
        {held && (
          <p className="mt-2 max-w-2xl text-base leading-6">
            <span className={`font-semibold ${proof.held!.percent >= 0.01 ? "text-down" : ""}`}>{held}</span> <span className="text-ink-2">That is one wallet. We cannot see others the dev may use.</span>
          </p>
        )}

        {status.state !== "unavailable" && (
          <div className="mt-6 grid gap-3">
            <SupplyBar quantum={proof.quantumPercent} wallet={percent - proof.quantumPercent} held={proof.held?.percent ?? 0} tall />
            <SupplyLegend quantum={proof.quantumPercent} wallet={percent - proof.quantumPercent} held={proof.held?.percent ?? null} />
          </div>
        )}
        {nearest !== null && (
          <div className="mt-8">
            <h2 className="text-sm text-ink-3">{total > 1 ? "First unlock in" : "Unlocks in"}</h2>
            <Countdown until={Number(nearest)} />
            {only && (
              <div className="mt-5">
                <Term made={only.madeAt!} opens={only.unlockTime} now={now} />
              </div>
            )}
          </div>
        )}
        {!locked && status.state !== "unavailable" && (
          <div className="mt-6 grid gap-2 sm:grid-cols-2">
            <a className="btn btn-primary btn-lg" href={`/lock?token=${address}`}>
              <ShieldCheck size={18} weight="fill" aria-hidden="true" /> I am the dev, lock {symbol ?? "it"}
            </a>
            <a className="btn btn-secondary btn-lg" href={postUrl(ask, url)} target="_blank" rel="noopener noreferrer">
              Ask the dev to lock
            </a>
          </div>
        )}

        {main && (
          <div className="mt-10">
            <TheKey lock={main} token={address} symbol={tag} part={total > 1 ? `the ${fmtPercent(percentOf(main.amount, BigInt(scan.totalSupply.value?.raw ?? 0)))}` : null} />
          </div>
        )}

        <section aria-labelledby="locks" className="mt-10">
          <h2 id="locks" className="mb-3 text-xl font-bold">
            {total === 1 ? "The lock" : total === 2 ? "Both locks" : total > 1 ? `The ${total} locks` : "What counts as a lock"}
          </h2>
          {proof.notes.length > 0 && status.state !== "unavailable" && (
            <p role="status" className="mb-3 flex items-start gap-2 rounded-control bg-panel px-4 py-3 text-ink-2">
              <WarningCircle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
              {proof.notes.join(" ")} The share shown is a minimum: locks held there are missing from it. Check again in a minute.
            </p>
          )}
          {counted.length > 0 ? (
            <>
              <ul className="border-b border-line">{counted.map(row)}</ul>
              {total > counted.length && <p className="mt-3 text-sm text-ink-3">Newest {counted.length} of {total} locks listed. All of them are in the share above.</p>}
            </>
          ) : (
            <p className="max-w-xl text-ink-2">
              {MIN_PERCENT}% or more of supply, for {MIN_DAYS} days or longer, in Q-Lock or PinkLock. Anything smaller or shorter does not stop a dump.
            </p>
          )}
          {others.length > 0 && (
            <details>
              <summary className="min-h-11 cursor-pointer py-3 text-ink-2 hover:text-ink">
                Left out of the total ({proof.skipped}){proof.skipped > others.length && `, newest ${others.length} listed`}
              </summary>
              <ul>{others.map(row)}</ul>
            </details>
          )}
        </section>

        {positions.length > 0 && (
          <section aria-labelledby="liquidity" className="mt-10">
            <h2 id="liquidity" className="mb-2 text-xl font-bold">
              Locked liquidity
            </h2>
            <ul className="-mx-3">
              {positions.map((p) => (
                <PositionLine key={p.key} p={p} />
              ))}
            </ul>
          </section>
        )}
      </div>

      <aside aria-label="Share, buy and check" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <SharePanel text={post} url={url} image={`/t/${address}/opengraph-image`} file={`q-lock-${symbol ?? address}.png`} title={locked ? "Share the proof" : "Share what you found"} />
        <div className="mt-6 max-md:hidden">{buy}</div>
        <p className="mt-3 text-center">
          <Out href={okxTokenUrl(address)}>Price, holders and liquidity on OKX</Out>
        </p>
        <dl className="mt-6 divide-y divide-line border-y border-line">
          {worth !== null && worth >= 100 && locked && (
            <div className="flex min-h-11 items-center justify-between gap-4">
              <dt className="text-ink-3">Value locked</dt>
              <dd className="font-semibold">{fmtUsd(worth)}</dd>
            </div>
          )}
          {facts.map(([k, v]) => (
            <div key={k} className="flex min-h-11 items-center justify-between gap-4 py-1">
              <dt className="shrink-0 text-ink-3">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
        {vault && <VaultLine vault={vault} />}
      </aside>

      <div className="trade-bar fixed inset-x-0 bottom-0 z-20 grid grid-cols-[1fr_auto] gap-2 border-t border-line bg-ground p-2 pb-[calc(8px+env(safe-area-inset-bottom))] md:hidden">
        {buy}
        <ShareButton className="btn btn-secondary btn-lg" text={post} url={url} label="Share" />
      </div>
    </article>
  );
}

const Address = ({ a, full = false }: { a: string; full?: boolean }) => (
  <span className="inline-flex max-w-full items-center gap-1">
    <a className="link hit font-mono text-xs break-all" href={explorerUrl(a)} target="_blank" rel="noopener noreferrer">
      {full ? a : shortAddress(a)}
      <span className="sr-only"> (opens the explorer)</span>
    </a>
    <CopyButton text={a} what="Address" />
  </span>
);

export function ProofSkeleton() {
  return (
    <div role="status" aria-busy="true" className="page grid gap-10 pt-6 pb-16 md:pt-10 lg:grid-cols-[minmax(0,1fr)_368px]">
      <p className="sr-only">Reading the locks on X Layer</p>
      <div>
        <div className="flex items-end gap-5 md:gap-8">
          <div className="skeleton h-21 w-21 !rounded-panel md:mt-19 md:h-38 md:w-38" />
          <div className="grid flex-1 gap-3">
            <div className="skeleton h-5 w-28" />
            <div className="skeleton h-12 w-56 max-w-full" />
          </div>
        </div>
        <div className="skeleton mt-6 h-2" />
        <div className="skeleton mt-8 h-16 !rounded-control" />
        <div className="skeleton mt-10 h-64 !rounded-panel" />
      </div>
      <div className="skeleton aspect-[1200/630] w-full !rounded-panel" />
    </div>
  );
}
