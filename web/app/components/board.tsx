import { ArrowSquareOut, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { shortAddress, txUrl } from "./address";
import { BoardTable } from "./board-table";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtPercent, fmtUsd } from "./format";
import { KeyChip } from "./key-chip";
import { isoOf, kindOf, stateOf } from "./proof";
import { LockedToken, PairIcon, TokenIcon, type LockKind } from "./token-icon";
import { readBoard, type BoardRow, type PositionRow, type VaultRow } from "./vault-data";
import { VaultLine } from "./vault-line";

// By pool depth, not by value: a price in a $40 pool can put any number on a lock.
const byLiquidity = (rows: BoardRow[]) => [...rows].sort((a, b) => (b.liquidity ?? -1) - (a.liquidity ?? -1));

/** The locked coin with the deepest pool, drawn as what it is: the coin with a shackle on it. */
export async function TopLock() {
  const top = byLiquidity((await readBoard()).rows)[0];
  if (!top) return null;
  const name = top.symbol ?? top.name ?? "Token";
  const lock = { address: top.token, symbol: top.symbol, state: stateOf(top.percent), kind: kindOf(top.percent, top.quantum) as LockKind };
  return (
    <Link href={`/t/${top.token}`} className="group panel flex items-center gap-4 p-4 transition-colors hover:border-line-strong lg:w-80 lg:flex-col lg:gap-6 lg:p-8 lg:text-center">
      <span className="lg:hidden">
        <LockedToken {...lock} size={72} />
      </span>
      <span className="hidden lg:block">
        <LockedToken {...lock} size={148} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm text-ink-2">Most liquid locked coin</span>
        <span className="mt-1 block text-2xl leading-8 font-extrabold break-words">
          {fmtPercent(top.percent)} of {name}
        </span>
        <span className="mt-1 block text-sm text-ink-2">
          {top.value !== null && `${fmtUsd(top.value)} · `}
          {top.nearest === null ? (
            "locked for good"
          ) : (
            <>
              unlocks in <TimeLeft until={Number(top.nearest)} />
            </>
          )}
        </span>
      </span>
    </Link>
  );
}

/** Real tokens to try, so the search is never a blank box. */
export async function QuickPicks() {
  // One chip per ticker: copycats reuse popular ones, and the deepest pool is the best guess at the original.
  const picks = byLiquidity((await readBoard()).rows).filter((r, i, all) => all.findIndex((x) => x.symbol?.toLowerCase() === r.symbol?.toLowerCase()) === i).slice(0, 4);
  if (!picks.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Tokens to check">
      {picks.map((r) => (
        <li key={r.token}>
          <Link href={`/t/${r.token}`} prefetch={false} className="inline-flex min-h-11 items-center gap-2 rounded-control bg-raised pr-3.5 pl-2 text-sm font-semibold hover:bg-line">
            <TokenIcon address={r.token} symbol={r.symbol} size={26} />
            {r.symbol ?? r.name ?? shortAddress(r.token)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Stats({ rows }: { rows: BoardRow[] }) {
  const priced = rows.flatMap((r) => (r.value === null ? [] : [r.value]));
  const value = priced.length ? priced.reduce((a, b) => a + b, 0) : null;
  const next = rows.filter((r) => r.nearest !== null).sort((a, b) => Number(a.nearest! - b.nearest!))[0];
  const half = rows.filter((r) => r.percent >= 50).length;
  const stat = "px-4 py-4 md:px-6";
  return (
    <dl className="panel mb-8 grid grid-cols-2 divide-line max-md:[&>div:nth-child(n+3)]:border-t max-md:[&>div:nth-child(even)]:border-l md:grid-cols-4 md:divide-x">
      <div className={stat}>
        <dt className="text-sm text-ink-2">Value locked{value !== null && priced.length < rows.length && `, ${priced.length} of ${rows.length} priced`}</dt>
        <dd className="mt-1 text-xl font-bold">{fmtUsd(value)}</dd>
      </div>
      <div className={`${stat} border-line`}>
        <dt className="text-sm text-ink-2">Coins with a real lock</dt>
        <dd className="mt-1 text-xl font-bold">{rows.length}</dd>
      </div>
      <div className={`${stat} border-line`}>
        <dt className="text-sm text-ink-2">Half or more locked</dt>
        <dd className="mt-1 text-xl font-bold">{half}</dd>
      </div>
      <div className={`${stat} border-line`}>
        <dt className="truncate text-sm text-ink-2">Next unlock{next?.symbol ? `, ${next.symbol}` : ""}</dt>
        <dd className="mt-1 text-xl font-bold">{next ? <TimeLeft until={Number(next.nearest)} /> : "--"}</dd>
      </div>
    </dl>
  );
}

const Opens = ({ permanent, unlockTime, released }: { permanent: boolean; unlockTime: bigint; released?: boolean }) =>
  released ? (
    <>Released to its owner</>
  ) : permanent ? (
    <>Locked for good</>
  ) : (
    <>
      <TimeLeft until={Number(unlockTime)} /> · {fmtDate(isoOf(unlockTime))}
    </>
  );

const TxLink = ({ tx }: { tx: string }) => (
  <a className="relative z-1 inline-flex min-h-11 items-center gap-1 text-sm text-ink-2 hover:text-ink" href={txUrl(tx)} target="_blank" rel="noopener noreferrer">
    Transaction <ArrowSquareOut size={14} aria-hidden="true" />
    <span className="sr-only">(opens in a new tab)</span>
  </a>
);

const LINE = "relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-raised md:px-6";
const STRETCH = "after:absolute after:inset-0";

export function PositionLine({ p }: { p: PositionRow }) {
  return (
    <li className={LINE}>
      {p.pair && <PairIcon a={p.pair[0]} b={p.pair[1]} />}
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold">
          <Link href={`/lock/${p.id}`} className={STRETCH}>
            {p.pair ? `${p.pair[0].symbol} / ${p.pair[1].symbol}` : `Position #${p.tokenId}`}
          </Link>
        </p>
        <p className="text-sm text-ink-2">
          {p.kind} liquidity · <Opens permanent={p.permanent} unlockTime={p.unlockTime} />
        </p>
      </div>
      <span className="hidden sm:block">
        <KeyChip quantum />
      </span>
      {p.tx && <TxLink tx={p.tx} />}
    </li>
  );
}

function VaultLock({ r }: { r: VaultRow }) {
  return (
    <li className={LINE}>
      {!r.isNFT && <TokenIcon address={r.token} symbol={r.symbol} size={36} />}
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold">
          <Link href={`/lock/${r.id}`} className={STRETCH}>
            {r.what}
          </Link>
        </p>
        <p className="text-sm text-ink-2">
          <Opens permanent={r.permanent} unlockTime={r.unlockTime} released={r.released} />
          {r.ours && " · by the Q-Lock team"}
        </p>
      </div>
      <span className="hidden sm:block">
        <KeyChip quantum />
      </span>
      <TxLink tx={r.tx} />
    </li>
  );
}

export async function Board() {
  const { rows, positions, vault, complete } = await readBoard();
  return (
    <>
      {rows.length > 0 && <Stats rows={rows} />}
      {!complete && (
        <p role="status" className="mb-4 flex items-start gap-3 rounded-panel border border-warn/40 p-4 text-sm leading-5">
          <WarningCircle size={20} className="shrink-0 text-warn" aria-hidden="true" />
          One of the lock sources did not answer, so this list may be missing tokens. Reload in a minute.
        </p>
      )}
      <BoardTable rows={rows} />
      {vault && vault.rows.length > 0 && (
        <section aria-labelledby="own" className="mt-12">
          <h2 id="own" className="text-2xl font-bold">
            Latest Quantum-Locks
          </h2>
          <p className="mt-1 text-ink-2">
            {vault.total.toString()} made so far, read at block <span className="font-mono text-sm">{vault.block.toLocaleString("en-US")}</span>.
          </p>
          <ul className="panel mt-4 divide-y divide-line overflow-hidden">
            {vault.rows.map((r) => (
              <VaultLock key={r.id.toString()} r={r} />
            ))}
          </ul>
          <VaultLine vault={vault.address} />
        </section>
      )}
      {positions.length > 0 && (
        <section aria-labelledby="positions" className="mt-12">
          <h2 id="positions" className="text-2xl font-bold">
            Locked liquidity
          </h2>
          <ul className="panel mt-4 divide-y divide-line overflow-hidden">
            {positions.map((p) => (
              <PositionLine key={p.key} p={p} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function BoardSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <p className="sr-only">Reading the locks on X Layer</p>
      <div className="skeleton mb-8 h-20 rounded-panel" />
      <div className="skeleton mb-4 h-11 w-72" />
      <div className="panel divide-y divide-line">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="flex h-[72px] items-center gap-3 px-4">
            <div className="skeleton h-11 w-11 rounded-control" />
            <div className="skeleton h-4 w-32" />
            <div className="skeleton ml-auto h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}
