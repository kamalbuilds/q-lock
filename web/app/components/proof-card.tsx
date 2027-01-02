import { ArrowSquareOut, Lightning, ShieldCheck, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import type { Market } from "@/lib/market";
import { PINKLOCK } from "@/lib/pinklock";
import type { TokenScan } from "@/lib/scan";
import { opening } from "../t/facts";
import { explorerUrl, okxBuyUrl, okxTokenUrl, shortAddress, txUrl } from "./address";
import { AskChain } from "./ask-chain";
import { PoolRow, PositionLine } from "./board";
import { CopyButton } from "./copy";
import { TimeLeft } from "./countdown";
import { fmtAmount, fmtDate, fmtLeft, fmtPercent, fmtTime, fmtUsd, NONE } from "./format";
import { KeyCompare } from "./key-compare";
import { bytesOf } from "./key-plate";
import { isLoose, isoOf, kindOf, launchLocked, lockingWallets, lookedFor, ownLock, percentOf, soonLook, type LockState } from "./proof";
import { coinText, noLockTitle, postUrl, shareText, soonLine } from "./share";
import { ShareButton } from "./share-button";
import { SharePanel } from "./share-panel";
import { SupplyBar, SupplyLegend } from "./supply-bar";
import { LockedToken, type LockKind } from "./token-icon";
import { verifiedSource, type LockView, type PositionRow, type Proof } from "./vault-data";
import { LOCKERS, VaultNote, vaultOpen } from "./vault-note";

const DAY = 86_400;
/** Locks listed before the rest are folded away. */
const IN_VIEW = 2;

/** Dates and the product name stay on one line. */
const Nw = ({ children }: { children: ReactNode }) => <span className="whitespace-nowrap">{children}</span>;
const On = ({ at }: { at: bigint }) => <Nw>{fmtDate(isoOf(at))}</Nw>;

function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="inline-flex min-h-11 items-center gap-1 text-xs text-ink-2 hover:text-ink lg:min-h-6" href={href} target="_blank" rel="noopener noreferrer">
      {children} <ArrowSquareOut size={14} aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

const OkxPage = ({ token, children }: { token: string; children: ReactNode }) => (
  <a className="link hit" href={okxTokenUrl(token)} target="_blank" rel="noopener noreferrer">
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);

const every = (sec: number) => (sec % DAY === 0 ? (sec === DAY ? "day" : `${sec / DAY} days`) : `${Math.round(sec / 3600)} hours`);

function Terms({ v }: { v: LockView }) {
  if (v.pq) return v.permanent ? <>Nobody can open it, not even the wallet that locked it.</> : <>Only its own key file opens it.</>;
  const s = v.pink!.schedule;
  return (
    <>
      Anyone holding wallet{" "}
      <a className="link hit font-mono text-xs" href={explorerUrl(v.pink!.owner)} target="_blank" rel="noopener noreferrer">
        {shortAddress(v.pink!.owner)}
      </a>{" "}
      can take {v.steps ? "what opens" : "it"}.
      {"everySec" in s && (
        <>
          {" "}
          {s.firstBps / 100}% opens on <On at={s.opens} />, then {s.eachBps / 100}% every {every(s.everySec)} until <On at={s.fullBy} />.
        </>
      )}
    </>
  );
}

/** The lock as a post, or null once it can be opened. */
function lockText(v: LockView, scan: TokenScan, now: bigint, free: Proof["held"]): string | null {
  if (v.released || !v.counted || (!v.permanent && v.unlockTime <= now)) return null;
  const token = { symbol: scan.symbol.value ?? shortAddress(scan.address), decimals: scan.decimals.value ?? 18, percent: percentOf(v.amount, BigInt(scan.totalSupply.value?.raw ?? 0)), free };
  return shareText({ ...v, steps: !!v.pink && "everySec" in v.pink.schedule }, token);
}

function LockRow({ v, scan, now, url, price, free, maker }: { v: LockView; scan: TokenScan; now: bigint; url: string; price: number | null; free: Proof["held"]; maker?: Props["maker"] }) {
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const decimals = scan.decimals.value ?? 18;
  const pct = percentOf(v.amount, supply);
  const text = lockText(v, scan, now, free);
  const usd = price !== null ? price * Number(v.amount) * 10 ** -decimals : null;
  return (
    <li className="border-t border-line py-3 leading-5">
      <div className="flex items-start justify-between gap-4">
        <p className="text-base leading-6 font-semibold">
          {fmtAmount(v.amount, decimals)}{" "}
          <span className="text-xs font-normal text-ink-3">
            {pct < 0.01 && v.amount > 0n ? "under 0.01%" : fmtPercent(pct)} of supply{usd !== null && `, ${fmtUsd(usd)}`}
          </span>
        </p>
        <span className={`chip mt-0.5 ${v.pq ? "chip-quantum" : "chip-wallet"}`}>{v.locker}</span>
      </div>
      <p className="mt-1">
        {v.permanent ? (
          "Never opens."
        ) : (
          <>
            {v.steps ? "The next part opens" : "Opens"} <On at={v.unlockTime} />, in <TimeLeft until={Number(v.unlockTime)} />.
          </>
        )}
        {v.madeAt !== null && (
          <span className="text-ink-3">
            {" "}
            <Nw>
              Made <On at={v.madeAt} />.
            </Nw>
          </span>
        )}
      </p>
      <p className="text-ink-2">
        <Terms v={v} />
      </p>
      {v.pq && (
        <p className="text-ink-2">
          Made by{" "}
          <a className="link hit font-mono text-xs" href={explorerUrl(v.pq.creator)} target="_blank" rel="noopener noreferrer">
            {shortAddress(v.pq.creator)}
          </a>
          {v.pq.ours && ", the Q-Lock team"}
          {maker?.(v.pq.creator)}.
        </p>
      )}
      {v.skip && <p className="text-warn">Not counted. {v.skip}</p>}
      <p className="flex flex-wrap gap-x-4">
        {v.tx && <Out href={txUrl(v.tx)}>Transaction</Out>}
        {v.pink && <Out href={explorerUrl(PINKLOCK)}>PinkLock contract</Out>}
        {text && <Out href={postUrl(text, url)}>Post</Out>}
      </p>
    </li>
  );
}

/** small: three of them share one row. */
const Figure = ({ n, label, tone, small = false }: { n: string; label: string; tone: string; small?: boolean }) => (
  <p className={`min-w-0 ${tone}`}>
    <span className={`block font-bold tracking-[-0.02em] ${small ? "text-[28px] leading-8 md:text-[40px] md:leading-11" : "text-[40px] leading-11 md:text-[56px] md:leading-14"}`}>{n}</span>
    <span className="block text-sm leading-5 font-semibold md:text-base">{label}</span>
  </p>
);

/** "9.50% opens 2 Apr 2027, in 89 days", and who can open it from then. */
function Opening({ proof, counted, supply, now, quantum, pink }: { proof: Proof; counted: LockView[]; supply: bigint; now: bigint; quantum: boolean; pink: boolean }) {
  const at = proof.judgement?.nearest ?? null;
  if (at === null) return <p>{pink ? "Locked for good. It never opens." : "Nobody can open this, not even the wallet that locked it."}</p>;
  // locks left out of the list would be missing from that day's sum
  const part = proof.judgement!.counted === counted.length ? opening(counted, at, supply) : null;
  return (
    <p>
      <strong className="font-semibold">
        {part === null ? "The next opening is " : `${fmtPercent(part)} opens `}
        <On at={at} />, in {fmtLeft(Number(at - now))}.
      </strong>{" "}
      <span className="text-ink-2">
        {quantum && pink ? (
          <>
            The <Nw>Q-Lock</Nw> share needs its own key file. The PinkLock share opens with a wallet.
          </>
        ) : pink ? (
          proof.judgement!.parts ? "Whoever holds the wallet behind a lock can take what opens." : "From then anyone with the locking wallet can take it."
        ) : (
          "Only its own key file opens it, not a wallet."
        )}
      </span>
    </p>
  );
}

export type Launch = { wallet: string; percent: number };

/** What the wallet that launched a coin holds right now. Null when the launch or the balance could not be read. */
export function DevAnswer({ token, symbol, dev }: { token: string; symbol: string; dev: Launch | null }) {
  const loose = isLoose(dev?.percent ?? null);
  return (
    <div className="grid gap-3">
      {dev && (
        <>
          <Figure n={dev.percent >= 0.01 ? fmtPercent(dev.percent) : "0%"} label="in the launch wallet" tone={loose ? "text-down" : ""} />
          {loose && <SupplyBar quantum={0} wallet={0} held={dev.percent} tall />}
        </>
      )}
      <p className="text-base leading-6">
        {dev ? (
          <>
            <Address a={dev.wallet} /> launched {symbol}. Other wallets are not checked. For linked wallets and bundlers, see <OkxPage token={token}>{symbol}&apos;s page on OKX</OkxPage>.
          </>
        ) : (
          <>
            We could not read what the wallet that launched {symbol} holds. <OkxPage token={token}>See the holders on OKX</OkxPage>.
          </>
        )}
      </p>
    </div>
  );
}

/** A warning beside the locked share: anybody can lock a coin they bought, and that is no promise by whoever launched it. */
export const NotByLaunch = ({ dev, proof, supply }: { dev: Launch | null; proof: Proof; supply: bigint }) =>
  dev && !ownLock(dev.wallet, proof.makers, supply) ? <p className="text-sm leading-5 font-semibold text-warn">{(proof.judgement?.percent ?? 0) > proof.quantumPercent ? "The Q-Lock share was not locked by the launch wallet." : "Not locked by the launch wallet."}</p> : null;

/** The launch wallet of a coin that has locks: who locked and who launched are often two wallets. */
export const LaunchLine = ({ dev, lockers, supply, sure }: { dev: Launch | null; lockers: Proof["lockers"]; supply: bigint; /** every locker answered, so a wallet that is not among these made no lock */ sure: boolean }) => (
  <p className="text-sm leading-5 text-ink-2">
    {dev ? (
      <>
        Launch wallet <Address a={dev.wallet} /> holds <span className={`font-semibold ${isLoose(dev.percent) ? "text-down" : "text-ink"}`}>{dev.percent >= 0.01 ? fmtPercent(dev.percent) : "0%"}</span>.{" "}
        {launchLocked(dev.wallet, lockers, supply, sure)}
      </>
    ) : (
      "The wallet that launched this coin could not be read."
    )}
  </p>
);

/** The first thing to do on a coin with no lock: asking a dev to lock makes sense only when a wallet we know has something to lock. */
export const Lead = ({ dev, ask, found, url }: { dev: Launch | null; ask: string; /** what the page found, for sharing */ found: string; url: string }) => {
  const share = (cls: string) => <ShareButton className={`btn btn-lg ${cls}`} text={found} url={url} label="Share" />;
  return isLoose(dev?.percent ?? null) ? (
    <>
      <a className="btn btn-primary btn-lg" href={postUrl(ask, url)} target="_blank" rel="noopener noreferrer">
        Ask the dev to lock
      </a>
      {share("btn-secondary")}
    </>
  ) : (
    <>
      {share("btn-primary")}
      <a className="btn btn-secondary btn-lg" href={okxTokenUrl(url.slice(url.lastIndexOf("/") + 1))} target="_blank" rel="noopener noreferrer">
        Holders on OKX
      </a>
    </>
  );
};

export const DevPending = () => (
  <div role="status" className="grid gap-3">
    <p className="text-ink-3">Reading what the launch wallet holds</p>
    <div className="skeleton h-11 w-40" />
    <div className="skeleton h-12" />
  </div>
);

/** The lock's own key over a wallet's, cell for cell. Fewer columns on a phone, so a cell stays large enough to see. */
const KeyStrip = ({ publicKey }: { publicKey: `0x${string}` }) => (
  <div className="mt-6">
    <div className="md:hidden">
      <KeyCompare publicKey={publicKey} name="This lock's key" cols={88} />
    </div>
    <div className="max-md:hidden">
      <KeyCompare publicKey={publicKey} name="This lock's key" cols={176} />
    </div>
  </div>
);

/** The chain's own answer about the signature, and the key that gave it. */
function TheKey({ lock, what, several }: { lock: LockView; /** what a wallet cannot open: this lock, these locks, or their share */ what: string; several: boolean }) {
  const { signed } = lock.pq!;
  return (
    <section aria-labelledby="key" className="rounded-panel bg-ice-panel p-4 md:p-6">
      <h2 id="key" className="text-xl font-bold text-ice">
        {lock.permanent ? `Nobody can open ${several ? "the newest lock" : "this lock"}` : `A stolen wallet cannot open ${what}`}
      </h2>
      <p className="mt-1 max-w-xl text-ink-2">
        {lock.permanent ? "This lock is permanent, so the vault refuses every release." : "Its key file holds two post-quantum keys, and both have to sign."}
        {several && " The check below is for the newest lock."}
      </p>
      {signed && (
        <>
          <div className="mt-4">
            <AskChain signed={signed} />
          </div>
          <KeyStrip publicKey={signed.publicKey} />
        </>
      )}
    </section>
  );
}

const Row = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="flex min-h-11 items-center justify-between gap-4 py-1">
    <dt className="shrink-0 text-ink-3">{k}</dt>
    <dd className="min-w-0 text-right">{children}</dd>
  </div>
);

/** The vault's own address, and its source once a verifier confirms it matches. */
async function VaultValue({ vault }: { vault: string }) {
  const source = await verifiedSource(vault as `0x${string}`);
  return (
    <>
      <Address a={vault} />
      {source && (
        <a className="link ml-2 inline-flex min-h-11 items-center font-semibold" href={source} target="_blank" rel="noopener noreferrer">
          Verified source<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </>
  );
}

type Props = {
  scan: TokenScan;
  proof: Proof;
  market: Market | null;
  positions: { rows: PositionRow[]; sure: boolean };
  origin: string;
  now: bigint;
  vault: string | null;
  /** the warning that other coins use this ticker, streamed in */
  ticker?: ReactNode;
  /** what the launch wallet holds, streamed in */
  dev?: ReactNode;
  /** what to do first on a coin with no lock, streamed in because it depends on that wallet */
  lead?: ReactNode;
  /** the share panel of a coin with no lock, streamed in for the same reason */
  panel?: ReactNode;
  /** whether the maker of a Q-Lock is the launch wallet, streamed in after its address */
  maker?: (creator: string) => ReactNode;
  /** the warning that the launch wallet did not make these Q-Locks */
  stranger?: ReactNode;
};

export function ProofCard({ scan, proof, market, positions, origin, now, vault, ticker, dev, lead, panel, maker, stranger }: Props) {
  const { address } = scan;
  const symbol = scan.symbol.value;
  const name = symbol ?? scan.name.value ?? shortAddress(address);
  const tag = symbol ? `$${symbol}` : shortAddress(address);
  const { status } = proof;
  const url = `${origin}/t/${address}`;
  const supply = BigInt(scan.totalSupply.value?.raw ?? 0);
  const percent = proof.judgement?.percent ?? 0;
  const quantum = proof.quantumPercent;
  const { kind, state }: { kind: LockKind; state: LockState } = status.state === "not_locked" ? soonLook(status.soon) : { kind: status.state === "unavailable" ? "unknown" : kindOf(percent, quantum), state: status.state };
  const locked = status.state === "locked" || status.state === "partly_locked";
  const noLock = status.state === "not_locked";
  const hasQuantum = quantum > 0;
  const hasPink = percent > quantum;
  const counted = proof.locks.filter((l) => !l.skip);
  const others = proof.locks.filter((l) => l.skip);
  const total = proof.judgement?.counted ?? 0;
  const post = !locked
    ? `${tag} on X Layer: the locks could not be read. Checked on Q-Lock.`
    : total > 1
      ? coinText({
          symbol: symbol ?? shortAddress(address),
          shares: [
            ...(hasQuantum ? [{ percent: quantum, on: "Q-Lock" as const, at: proof.opens.quantum, parts: proof.parts.quantum }] : []),
            ...(hasPink ? [{ percent: percent - quantum, on: "PinkLock" as const, at: proof.opens.wallet, parts: proof.parts.wallet }] : []),
          ],
          free: proof.held,
        })
      : (proof.locks.map((v) => lockText(v, scan, now, proof.held)).find((t) => t !== null) ?? `${tag} on X Layer: ${fmtPercent(percent)} locked. Checked on Q-Lock.`);
  const price = market?.priceUsd ?? null;
  const worth = price !== null && scan.decimals.value !== null && proof.judgement ? price * Number(proof.judgement.locked) * 10 ** -scan.decimals.value : null;
  const row = (v: LockView) => <LockRow key={v.key} v={v} scan={scan} now={now} url={url} price={price} free={proof.held} maker={maker} />;
  // the lock whose signature is checked and whose key is drawn
  const main = counted.find((l) => l.pq);
  const bySize = [...counted].sort((a, b) => (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1));

  const free = proof.held?.percent ?? null;
  const mixed = hasQuantum && hasPink;
  const parts = locked ? { quantum, wallet: percent - quantum, free } : undefined;
  // with no supply lock the deepest locked pool is the answer at the top, so the list below starts after it
  const pool = noLock ? proof.pools?.[0] : undefined;
  const pools = (proof.pools ?? []).slice(pool ? 1 : 0);
  const held = proof.held?.wallets ?? 1;
  const theWallets = `${held > 1 ? "" : "the "}${lockingWallets(held)}`;
  const fig = (n: string, label: string, tone: string) => <Figure key={label} n={n} label={label} tone={tone} small={mixed} />;
  const freeFigure = free !== null && (free >= 0.01 ? fig(fmtPercent(free), `free in ${theWallets}`, isLoose(free) ? "text-down" : "text-ink-2") : fig("0%", `more in ${theWallets}`, "text-ink-2"));
  const lockedFigure = fig(fmtPercent(percent), hasQuantum ? "locked in Q-Lock" : "locked on PinkLock", hasQuantum ? "text-ice" : "text-steel");
  // the larger share leads, except that a coin in both lockers always starts with ours
  const figures = mixed
    ? [fig(fmtPercent(quantum), "in Q-Lock", "text-ice"), fig(fmtPercent(percent - quantum), "on PinkLock", "text-steel"), freeFigure]
    : free !== null && free > percent
      ? [freeFigure, lockedFigure]
      : [lockedFigure, freeFigure];
  const wallets = held > 1 ? `the ${held} wallets behind these locks` : hasPink && !hasQuantum ? "the wallet that owns the lock" : hasPink ? "the wallet behind these locks" : "the wallet that made the lock";

  const buy = (
    <a className="btn btn-secondary btn-lg w-full" href={okxBuyUrl(address)} target="_blank" rel="noopener noreferrer">
      <Lightning size={16} weight="fill" aria-hidden="true" /> Buy on OKX DEX
    </a>
  );

  return (
    <article aria-labelledby="token-title" className="page grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-6 pt-4 pb-10 md:pt-10 md:pb-16 lg:grid-cols-[minmax(0,1fr)_368px]">
      <div className="min-w-0">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] content-start items-center gap-x-4 md:gap-x-8">
          <div className="md:row-span-2 md:self-start">
            <span className="md:hidden">
              <LockedToken address={address} symbol={symbol} kind={kind} state={state} size={64} parts={parts} />
            </span>
            <span className="max-md:hidden">
              <LockedToken address={address} symbol={symbol} kind={kind} state={state} size={152} parts={parts} />
            </span>
          </div>
          <div className="min-w-0 md:self-end">
            <h1 id="token-title" className="flex min-w-0 items-baseline gap-2 text-xl leading-6 font-bold">
              <span className="truncate">{name}</span>
              {scan.name.value && symbol && scan.name.value !== symbol && <span className="truncate text-sm font-normal text-ink-3 max-sm:hidden">{scan.name.value}</span>}
            </h1>
            <p className="mt-1 flex items-center gap-1 text-xs leading-4 text-ink-3">
              <Address a={address} />
            </p>
            {ticker}
          </div>
          <div className="col-span-2 mt-3 min-w-0 md:col-span-1 md:self-start">
            {locked ? (
              <div className={`grid gap-x-4 md:flex ${mixed ? "grid-cols-3 md:gap-x-10" : "grid-cols-2 md:gap-x-12"}`}>{figures}</div>
            ) : (
              <p className={`text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11 `}>
                {status.state === "not_locked" ? noLockTitle(status) : "Could not read the locks"}
              </p>
            )}
          </div>
        </div>

        {proof.notes.length > 0 && status.state !== "unavailable" && (
          <p role="status" className="mt-4 flex items-start gap-2 rounded-control bg-panel px-4 py-3 text-ink-2">
            <WarningCircle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
            {proof.notes.join(" ")} The share shown is a minimum: locks held there are missing from it. Check again in a minute.
          </p>
        )}

        {proof.backed !== null && (
          <p role="status" className="mt-4 flex items-start gap-2 rounded-control bg-panel px-4 py-3 text-warn">
            <WarningCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            The Q-Lock vault has {proof.backed < 0.01 ? "none" : `only ${fmtPercent(proof.backed)}`} of the {name} that was locked in it. The token took the rest out of the vault by itself. Only what is still there is counted on this page.
          </p>
        )}

        {locked && (
          <div className="mt-3 grid gap-3">
            <SupplyBar quantum={quantum} wallet={percent - quantum} held={free ?? 0} tall />
            <SupplyLegend quantum={quantum} wallet={percent - quantum} held={proof.held} />
            {stranger}
            <div className="grid gap-1 text-base leading-6">
              <p>
                {worth === null ? (
                  <span className="text-ink-2">No price found, so no dollar value.</span>
                ) : (
                  <>
                    <strong className="font-semibold">{fmtUsd(worth)} locked</strong> <span className="text-sm text-ink-3">at {market!.source}&apos;s price now</span>
                  </>
                )}
              </p>
              <Opening proof={proof} counted={counted} supply={supply} now={now} quantum={hasQuantum} pink={hasPink} />
            </div>
            <p className="text-sm leading-5 text-ink-2">
              {free === null ? `We could not read what ${wallets} still holds.` : `We check ${wallets} and no others.`} For linked wallets and bundlers, see <OkxPage token={address}>{symbol ?? "this coin"}&apos;s page on OKX</OkxPage>. <ReadAt block={scan.block} />
            </p>
            {dev}
          </div>
        )}

        {status.state === "not_locked" && (
          <div className="mt-3">
            {pool && (
              <div className="mb-3">
                <PoolRow p={pool} lead />
              </div>
            )}
            <p className="max-w-2xl text-base leading-6 text-ink-2">
              {status.soon ? `${soonLine(status.soon)} ` : status.note ? `${status.note} ` : ""}
              {lookedFor(LOCKERS)} {proof.pools === null && "Locked pools could not be read. Check again in a minute. "}
              <ReadAt block={scan.block} />
            </p>
            <section aria-labelledby="launch" className="mt-6">
              <h2 id="launch" className="sr-only">
                What the launch wallet holds
              </h2>
              {dev}
            </section>
            <div className="mt-6 grid grid-cols-2 gap-2 max-md:hidden">{lead}</div>
            <p className="mt-2">
              <a className="link inline-flex min-h-11 items-center text-ink-2" href={`/lock?token=${address}`}>
                Are you the dev? {vaultOpen() ? "Lock" : "Prepare a lock for"} {symbol ?? "it"}
              </a>
            </p>
            {buy}
          </div>
        )}

        {status.state === "unavailable" && (
          <div className="mt-3">
            <p className="max-w-2xl text-base leading-6 text-ink-2">{status.reason} Until a lock shows here, treat the dev as free to sell.</p>
            <a className="btn btn-primary mt-4" href={`/t/${address}`}>
              Try again
            </a>
          </div>
        )}

        {(counted.length > 0 || others.length > 0) && (
          <section aria-labelledby="locks" className="mt-8">
            <h2 id="locks" className="mb-2 text-xl font-bold">
              {total === 1 ? "The lock" : total === 2 ? "Both locks" : total > 1 ? `The ${total} locks` : "Locks that do not count"}
            </h2>
            {counted.length > 0 && <ul className="border-b border-line">{bySize.slice(0, IN_VIEW).map(row)}</ul>}
            {bySize.length > IN_VIEW && (
              <details>
                <summary className="min-h-11 cursor-pointer py-3 text-ink-2 hover:text-ink">Show {bySize.length - IN_VIEW} smaller {bySize.length - IN_VIEW === 1 ? "lock" : "locks"}</summary>
                <ul className="border-b border-line">{bySize.slice(IN_VIEW).map(row)}</ul>
              </details>
            )}
            {total > counted.length && <p className="mt-3 text-sm text-ink-3">Newest {counted.length} of {total} locks listed. All of them are in the share above.</p>}
            {others.length > 0 && (
              <details>
                <summary className="min-h-11 cursor-pointer py-3 text-ink-2 hover:text-ink">
                  Left out of the total ({proof.skipped}){proof.skipped > others.length && `, newest ${others.length} listed`}
                </summary>
                <ul>{others.map(row)}</ul>
              </details>
            )}
          </section>
        )}

        {locked && !hasQuantum && (
          <div className="mt-6 rounded-panel bg-panel p-4">
            <p className="text-ink-2">
              <strong className="font-semibold text-ice">Are you the dev?</strong> A <Nw>Q-Lock</Nw> opens only with your key file, so a stolen wallet cannot open it.
            </p>
            <a className="btn btn-secondary mt-3 max-md:w-full" href={`/lock?token=${address}`}>
              <ShieldCheck size={16} weight="fill" aria-hidden="true" /> {vaultOpen() ? "Lock" : "Prepare a lock for"} {symbol ?? "it"} with Q-Lock
            </a>
            <VaultNote className="mt-2" />
          </div>
        )}

        {main && (
          <div className="mt-8">
            <TheKey lock={main} several={counted.filter((l) => l.pq).length > 1} what={hasPink ? `the ${fmtPercent(quantum)}` : total > 1 ? "these locks" : "this lock"} />
          </div>
        )}

        {!positions.sure && <p className="mt-8 text-ink-2">Locked liquidity positions could not be read, so one may be missing here. Check again in a minute.</p>}

        {positions.rows.length + pools.length > 0 && (
          <section aria-labelledby="liquidity" className="mt-8">
            <h2 id="liquidity" className="mb-2 text-xl font-bold">
              {pool ? "Other locked pools" : "Locked liquidity"}
            </h2>
            <ul className="-mx-3">
              {pools.map((p) => (
                <li key={p.pool} className="px-3 py-3">
                  <PoolRow p={p} />
                </li>
              ))}
              {positions.rows.map((p) => (
                <PositionLine key={p.key} p={p} />
              ))}
            </ul>
          </section>
        )}

        <details className="mt-8 border-y border-line">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-ink-2 hover:text-ink">Technical proof</summary>
          <dl className="divide-y divide-line border-t border-line">
            <Row k="Token contract">
              <Address a={address} />
            </Row>
            <Row k="Total supply">{scan.totalSupply.value && scan.decimals.value !== null ? fmtAmount(supply, scan.decimals.value) : NONE}</Row>
            <Row k="Read at">
              Block {scan.block.toLocaleString("en-US")}, <Nw>{fmtDate(scan.scannedAt)}</Nw>, <Nw>{fmtTime(scan.scannedAt)}</Nw>
            </Row>
            {proof.locks.some((l) => l.pink) && (
              <Row k="PinkLock contract">
                <Address a={PINKLOCK} />
              </Row>
            )}
            {vault && (
              <Row k="Q-Lock vault">
                <VaultValue vault={vault} />
              </Row>
            )}
            {main && (
              <Row k="Key fingerprint">
                <span className="inline-flex items-center gap-1">
                  <span className="font-mono text-xs">{shortAddress(main.pq!.hash)}</span>
                  <CopyButton text={main.pq!.hash} what="Key fingerprint" />
                </span>
              </Row>
            )}
            {main?.pq!.signed && (
              <Row k="Whole public key">
                <span className="inline-flex items-center gap-1">
                  {bytesOf(main.pq!.signed.publicKey)} bytes
                  <CopyButton text={main.pq!.signed.publicKey} what="Public key" />
                </span>
              </Row>
            )}
          </dl>
        </details>
      </div>

      {/* on a phone the no-lock page already asks and shares from its bottom bar */}
      <aside aria-label="Share and check" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <div className={noLock ? "max-md:hidden" : ""}>{noLock ? panel : <SharePanel {...panelOf(address, symbol, url)} text={post} title={locked ? "Share the proof" : "Share what you found"} />}</div>
        {!noLock && <div className="mt-4 max-md:hidden">{buy}</div>}
        <p className="mt-2 text-center">
          <Out href={okxTokenUrl(address)}>Price, holders and liquidity on OKX</Out>
        </p>
      </aside>

      <div className={`trade-bar fixed inset-x-0 bottom-0 z-20 grid gap-2 border-t border-line bg-ground p-2 pb-[calc(8px+env(safe-area-inset-bottom))] md:hidden ${noLock ? "grid-cols-2" : "grid-cols-[1fr_auto]"}`}>
        {noLock ? (
          lead
        ) : (
          <>
            {buy}
            <ShareButton className="btn btn-secondary btn-lg" text={post} url={url} label="Share" />
          </>
        )}
      </div>
    </article>
  );
}

/** The block every number on the page was read at, in reach of the numbers. */
const ReadAt = ({ block }: { block: number }) => (
  <span className="text-xs text-ink-3">
    <Nw>Read at block {block.toLocaleString("en-US")}</Nw>
  </span>
);

/** What a share panel shows for a coin, whatever it says. */
export const panelOf = (address: string, symbol: string | null, url: string) => ({ url, image: `/t/${address}/opengraph-image`, file: `q-lock-${symbol ?? address}.png` });

const Address = ({ a }: { a: string }) => (
  <span className="inline-flex max-w-full items-center gap-1">
    <a className="link hit font-mono text-xs break-all" href={explorerUrl(a)} target="_blank" rel="noopener noreferrer">
      {shortAddress(a)}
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
        <div className="flex items-end gap-4 md:gap-8">
          <div className="skeleton h-16 w-16 !rounded-panel md:h-38 md:w-38" />
          <div className="grid flex-1 gap-3">
            <div className="skeleton h-5 w-28" />
            <div className="skeleton h-12 w-56 max-w-full" />
          </div>
        </div>
        <div className="skeleton mt-6 h-2" />
        <div className="skeleton mt-8 h-16 !rounded-control" />
        <div className="skeleton mt-10 h-64 !rounded-panel" />
      </div>
      <div className="skeleton aspect-[1200/630] w-full !rounded-panel max-md:hidden" />
    </div>
  );
}
