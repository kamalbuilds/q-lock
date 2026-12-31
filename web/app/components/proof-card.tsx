import type { ReactNode } from "react";
import { PINKLOCK } from "@/lib/pinklock";
import type { TokenScan } from "@/lib/scan";
import { explorerUrl, okxBuyUrl, okxTokenUrl, shortAddress, txUrl } from "./address";
import { fmtAmount, fmtDate, fmtLeft, fmtPercent, fmtTime } from "./format";
import { LockPlate, wordOf } from "./lock-status";
import { isoOf, percentOf } from "./proof";
import { postUrl, shareText } from "./share";
import { OPENS_SENTENCE, type LockView, type Proof } from "./vault-data";
import { LockerChip, VaultLine } from "./vault-line";

const DAY = 86_400;

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

const every = (sec: number) => (sec % DAY === 0 ? `${sec / DAY} day${sec === DAY ? "" : "s"}` : `${Math.round(sec / 3600)} hours`);

function Terms({ v }: { v: LockView }) {
  if (v.pq)
    return (
      <p>
        {v.permanent ? "Nobody. This lock never opens." : `Only the locker's post-quantum key, after the date${v.pq.dual ? ", plus a second signature from a different kind of post-quantum key" : ""}.`}{" "}
        <span className="text-ink-2">A stolen wallet key alone cannot open it.</span>
      </p>
    );
  const s = v.pink!.schedule;
  return (
    <p>
      The owner&apos;s wallet key{" "}
      <span className="font-mono text-[13px]">
        <a className="underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={explorerUrl(v.pink!.owner)} target="_blank" rel="noopener noreferrer">
          {shortAddress(v.pink!.owner)}
        </a>
      </span>
      .{" "}
      <span className="text-ink-2">
        {"everySec" in s
          ? `${s.firstBps / 100}% opens on ${fmtDate(isoOf(s.opens))}, then ${s.eachBps / 100}% every ${every(s.everySec)} until ${fmtDate(isoOf(s.fullBy))}.`
          : `All of it opens on ${fmtDate(isoOf(s.opens))}.`}
      </span>
    </p>
  );
}

/** The lock as a post on X, or null once it can be opened. */
function shareHref(v: LockView, scan: TokenScan, now: bigint, url: string): string | null {
  if (v.released || !v.counted || (!v.permanent && v.unlockTime <= now)) return null;
  const token = { symbol: scan.symbol.value ?? shortAddress(scan.address), decimals: scan.decimals.value ?? 18, percent: percentOf(v.amount, BigInt(scan.totalSupply.value?.raw ?? 0)) };
  return postUrl(shareText({ ...v, steps: !!v.pink && "everySec" in v.pink.schedule }, token), url);
}

function LockCard({ v, scan, now, vault, url }: { v: LockView; scan: TokenScan; now: bigint; vault: string | null; url: string }) {
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const decimals = scan.decimals.value ?? 18;
  const symbol = scan.symbol.value ?? "";
  const pct = percentOf(v.amount, supply);
  const left = Number(v.unlockTime - now);
  const fingerprint = v.pq?.hash;
  const share = shareHref(v, scan, now, url);
  return (
    <li className={`panel rounded-panel border border-line bg-panel p-4 ${v.skip ? "opacity-80" : ""}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          <LockerChip locker={v.locker} />
          {OPENS_SENTENCE[v.locker]}
          {v.pq?.ours && <span className="chip">Made by the Q-Lock team</span>}
        </p>
        {v.skip && <p className="text-[13px] text-ink-2">Not counted. {v.skip}</p>}
      </div>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-3">
        <span className="num text-[32px]">
          {fmtAmount(v.amount, decimals)} {symbol}
        </span>
        <span className="text-sm text-ink-2">{pct < 0.01 && v.amount > 0n ? "under 0.01%" : fmtPercent(pct)} of supply</span>
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-raised" aria-hidden="true">
        <div className="h-full rounded-full bg-ink-2" style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <dl className="mt-4 grid gap-4 text-sm leading-5 sm:grid-cols-2">
        <div>
          <dt className="label">Opens</dt>
          <dd className="mt-1 text-base">
            {v.permanent ? (
              "Never"
            ) : (
              <>
                {fmtDate(isoOf(v.unlockTime))}
                <span className="text-ink-2"> · {left > 0 ? `in ${fmtLeft(left)}` : "date has passed"}</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="label">Who can open it</dt>
          <dd className="mt-1">
            <Terms v={v} />
          </dd>
        </div>
        {fingerprint && (
          <div className="sm:col-span-2">
            <dt className="label">Post-quantum key fingerprint</dt>
            <dd className="mt-1">
              <p className="font-mono text-[13px] leading-5 break-all">{fingerprint}</p>
              <p className="mt-1 text-[13px] text-ink-2">The full key is in the lock transaction&apos;s calldata. Hash it to check it matches.</p>
            </dd>
          </div>
        )}
      </dl>
      <div className="mt-2 flex flex-wrap gap-x-5">
        {share && <Link href={share}>Share this lock</Link>}
        {v.tx && <Link href={txUrl(v.tx)}>Lock transaction</Link>}
        {v.pq && vault && <Link href={explorerUrl(vault)}>Q-Lock vault</Link>}
        {v.pink && <Link href={explorerUrl(PINKLOCK)}>PinkLock contract</Link>}
      </div>
    </li>
  );
}

export function ProofCard({ scan, proof, origin, now, vault }: { scan: TokenScan; proof: Proof; origin: string; now: bigint; vault: string | null }) {
  const { address } = scan;
  const symbol = scan.symbol.value;
  const title = symbol ?? scan.name.value ?? shortAddress(address);
  const cardUrl = `${origin}/t/${address}`;
  const tag = symbol ? `$${symbol}` : shortAddress(address);
  const { status } = proof;
  const pct = proof.judgement && proof.judgement.locked > 0n ? ` ${fmtPercent(proof.judgement.percent)} of supply.` : "";
  const askHref = postUrl(`Dev of ${tag}: holders cannot see a lock on your supply. Lock it with Q-Lock so everyone can check.`, cardUrl);
  const counted = proof.locks.filter((l) => !l.skip);
  const main = proof.locks.map((v) => shareHref(v, scan, now, cardUrl)).find((h) => h !== null);
  const postHref = main ?? postUrl(`${tag} on X Layer. Supply lock: ${wordOf(status).toLowerCase()}.${pct} Proof on Q-Lock.`, cardUrl);
  const others = proof.locks.filter((l) => l.skip);
  const supply = scan.totalSupply.value;

  return (
    <article aria-labelledby="token-title" className="rise">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 id="token-title" className="font-display text-[40px] leading-none font-bold tracking-[0.01em] break-words">
            {title}
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
            {scan.name.value && symbol && <span className="max-w-[16rem] truncate">{scan.name.value}</span>}
            <a className="inline-flex min-h-11 items-center font-mono text-[13px] text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink" href={explorerUrl(address)} target="_blank" rel="noopener noreferrer" aria-label={`Contract ${address}, opens explorer`}>
              {shortAddress(address)}
            </a>
          </p>
          {scan.name.value === null && symbol === null && <p className="mt-1 text-[13px] text-ink-2">This contract has no readable name or symbol.</p>}
        </div>
        {supply && scan.decimals.value !== null && (
          <div className="md:text-right">
            <p className="label">Total supply</p>
            <p className="num mt-1 text-[32px]">{fmtAmount(BigInt(supply.raw), scan.decimals.value)}</p>
          </div>
        )}
      </div>

      <div className="mt-6 grid items-start gap-4 md:grid-cols-[5fr_7fr]">
        <div className="grid gap-4 md:sticky md:top-4">
          <LockPlate status={status} askHref={askHref} />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <a className={`btn ${status.state === "not_locked" ? "btn-secondary" : "btn-primary"}`} href={postHref} target="_blank" rel="noopener noreferrer">
              Share this proof<span className="sr-only"> (opens X)</span>
            </a>
            <a className="btn btn-ghost" href={`/t/${address}/opengraph-image`} download={`q-lock-${symbol ?? address}.png`}>
              Save as image
            </a>
          </div>
        </div>
        <div>
          {counted.length > 0 ? (
            <ul className="grid gap-4" aria-label="Locks that count">
              {counted.map((v) => (
                <LockCard key={v.key} v={v} scan={scan} now={now} vault={vault} url={cardUrl} />
              ))}
            </ul>
          ) : (
            <div className="panel rounded-panel border border-line bg-panel p-4 md:p-6">
              <p className="label">Lock proof</p>
              <p className="mt-2 text-base leading-6 text-ink-2">
                {status.state === "unavailable"
                  ? "When a lock shows up here you see how much is locked, the unlock date and what opens it."
                  : "No lock to prove. If the dev locks, the amount, unlock date and key fingerprint show up here."}
              </p>
            </div>
          )}
          {others.length > 0 && (
            <details className="mt-4 panel rounded-panel border border-line bg-panel px-4">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Locks that are not counted ({others.length})</summary>
              <ul className="grid gap-4 pb-4">
                {others.map((v) => (
                  <LockCard key={v.key} v={v} scan={scan} now={now} vault={vault} url={cardUrl} />
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>

      {proof.notes.length > 0 && (
        <p role="status" className="mt-4 rounded-panel border border-partly/40 bg-partly/10 p-4 text-sm leading-5 text-ink">
          {proof.notes.join(" ")} The total above may miss locks held there. Check again in a minute.
        </p>
      )}

      <section aria-labelledby="okx" className="mt-8 panel rounded-panel border border-line bg-panel p-4 md:flex md:items-center md:justify-between md:gap-6 md:p-6">
        <div>
          <h2 id="okx" className="label">
            Price, liquidity, holders and risk checks
          </h2>
          <p className="mt-1 text-sm leading-5 text-ink-2">OKX shows those for every X Layer token. Q-Lock shows what OKX does not: who locked what, and what opens it.</p>
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row md:mt-0">
          <a className="btn btn-secondary" href={okxTokenUrl(address)} target="_blank" rel="noopener noreferrer">
            See it on OKX<span className="sr-only"> (opens in a new tab)</span>
          </a>
          <a className="btn btn-secondary" href={okxBuyUrl(address)} target="_blank" rel="noopener noreferrer">
            Buy on OKX DEX<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </section>

      <footer className="mt-8 border-t border-line pt-4 text-[13px] leading-5 text-ink-2">
        <p>
          Token read from X Layer at block <span className="font-mono">{scan.block.toLocaleString("en-US")}</span>, {fmtDate(scan.scannedAt)} {fmtTime(scan.scannedAt)}.
          {proof.blocks.qlock !== undefined && (
            <>
              {" "}Q-Lock vault at block <span className="font-mono">{proof.blocks.qlock.toLocaleString("en-US")}</span>.
            </>
          )}
          {proof.blocks.pink !== undefined && (
            <>
              {" "}PinkLock at block <span className="font-mono">{proof.blocks.pink.toLocaleString("en-US")}</span>, refreshed every 10 minutes.
            </>
          )}
        </p>
        {vault && <VaultLine vault={vault} />}
        <p className="mt-2">A lock only counts if it holds at least 1% of supply and opens in 7 days or more.</p>
      </footer>
    </article>
  );
}
