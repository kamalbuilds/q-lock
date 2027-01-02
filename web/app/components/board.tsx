import { ArrowSquareOut, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { txUrl } from "./address";
import { BoardTable } from "./board-table";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtUsd, NONE } from "./format";
import { KeyChip } from "./key-chip";
import { isoOf, MIN_PERCENT } from "./proof";
import { PairIcon, TokenIcon } from "./token-icon";
import { readBoard, type PositionRow, type VaultRow } from "./vault-data";
import { VaultLine } from "./vault-line";

/** What the whole list adds up to, in the strip over it. */
export async function Stats() {
  const { rows, hot } = await readBoard();
  if (!rows.length) return null;
  const read = hot.filter((r) => !r.unread);
  const safe = read.filter((r) => r.percent >= MIN_PERCENT).length;
  const priced = rows.flatMap((r) => (r.value === null ? [] : [r.value]));
  const next = rows.filter((r) => r.nearest !== null).sort((a, b) => Number(a.nearest! - b.nearest!))[0];
  return (
    <dl className="stat flex gap-6 md:gap-8">
      {read.length > 0 && (
        <div>
          <dt>Trending with a lock</dt>
          <dd className={safe === 0 ? "text-down" : ""}>
            {safe} of {read.length}
          </dd>
        </div>
      )}
      <div>
        <dt>
          Value locked{priced.length < rows.length && <span className="max-sm:hidden">{`, ${priced.length} of ${rows.length} priced`}</span>}
        </dt>
        <dd>{fmtUsd(priced.length ? priced.reduce((a, b) => a + b, 0) : null)}</dd>
      </div>
      <div className="max-md:hidden">
        <dt>Coins locked</dt>
        <dd>{rows.length}</dd>
      </div>
      <div className="min-w-0">
        <dt className="truncate">Next unlock{next?.symbol ? `, ${next.symbol}` : ""}</dt>
        <dd>{next ? <TimeLeft until={Number(next.nearest)} /> : NONE}</dd>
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

const LINE = "gut relative flex min-h-16 items-center gap-3 border-b border-line transition-colors hover:bg-panel";
const STRETCH = "after:absolute after:inset-0";

export function PositionLine({ p }: { p: PositionRow }) {
  return (
    <li className={LINE}>
      {p.pair && <PairIcon a={p.pair[0]} b={p.pair[1]} />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-base leading-5 font-semibold">
          <Link href={`/lock/${p.id}`} className={STRETCH}>
            {p.pair ? `${p.pair[0].symbol} / ${p.pair[1].symbol}` : `Position #${p.tokenId}`}
          </Link>
        </p>
        <p className="mt-1 text-xs leading-4 text-ink-3">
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
        <p className="truncate text-base leading-5 font-semibold">
          <Link href={`/lock/${r.id}`} className={STRETCH}>
            {r.what}
          </Link>
        </p>
        <p className="mt-1 text-xs leading-4 text-ink-3">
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
  const { rows, hot, positions, vault, readAt, complete } = await readBoard();
  return (
    <>
      {!complete && (
        <p role="status" className="gut flex items-center gap-2 border-b border-line py-3 text-ink-2">
          <WarningCircle size={16} className="shrink-0 text-warn" aria-hidden="true" />
          One of the lock sources did not answer, so this list may be missing locks. Reload in a minute.
        </p>
      )}
      <BoardTable rows={rows} hot={hot} readAt={readAt} />
      {vault && vault.rows.length > 0 && (
        <section aria-labelledby="own">
          <div className="gut flex flex-wrap items-center gap-x-4 border-b border-line py-3">
            <h2 id="own" className="text-base font-semibold">
              Latest Quantum-Locks
            </h2>
            <p className="text-xs text-ink-3">
              {vault.total.toString()} made so far, read at block {vault.block.toLocaleString("en-US")}
            </p>
            <div className="md:ml-auto">
              <VaultLine vault={vault.address} />
            </div>
          </div>
          <ul>
            {vault.rows.map((r) => (
              <VaultLock key={r.id.toString()} r={r} />
            ))}
          </ul>
        </section>
      )}
      {positions.length > 0 && (
        <section aria-labelledby="positions">
          <h2 id="positions" className="gut border-b border-line py-3 text-base font-semibold">
            Locked liquidity
          </h2>
          <ul>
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
      <div className="gut flex h-12 items-center border-b border-line">
        <div className="skeleton h-4 w-72" />
      </div>
      <div className="h-10 border-b border-line bg-panel" />
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className="gut flex h-16 items-center gap-3 border-b border-line">
          <div className="skeleton h-9 w-9" />
          <div className="skeleton h-4 w-28" />
          <div className="skeleton ml-auto h-4 w-20" />
          <div className="skeleton h-4 w-20 max-sm:hidden" />
        </div>
      ))}
    </div>
  );
}
