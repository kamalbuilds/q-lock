import { ArrowSquareOut, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import type { Hex } from "viem";
import { explorerUrl, shortAddress, txUrl } from "./address";
import { BoardGrid, Busiest } from "./board-grid";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtPercent } from "./format";
import { poolLine } from "./share";
import { KeyChip } from "./key-chip";
import { KeyCompare } from "./key-compare";
import { isoOf, MIN_DAYS, MIN_PERCENT } from "./proof";
import { PairIcon, TokenIcon } from "./token-icon";
import { readBoard, type PoolLock, type PositionRow, type VaultRow } from "./vault-data";
import { VaultLine } from "./vault-line";

/** Under the list: why the kind of key matters. Fewer cells in a row on a phone, so each stays large enough to see. */
const Why = ({ name, publicKey }: { name?: string; publicKey?: Hex }) => (
  <section aria-labelledby="why" className="mt-10 rounded-panel bg-ice-panel p-4 md:mt-12 md:p-6">
    <h2 id="why" className="mb-4 text-xl leading-7 font-bold">
      Steal the wallet behind an ordinary lock and you can open it on its date. <span className="text-ice">You can&apos;t open a Q-Lock.</span>
    </h2>
    <div className="md:hidden">
      <KeyCompare publicKey={publicKey} name={name && `Key of the ${name} Q-Lock`} cols={60} />
    </div>
    <div className="max-md:hidden">
      <KeyCompare publicKey={publicKey} name={name && `Key of the ${name} Q-Lock`} cols={150} />
    </div>
  </section>
);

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

const LINE = "relative flex min-h-18 items-center gap-3 rounded-control px-3 transition-colors hover:bg-panel";
const STRETCH = "after:absolute after:inset-0";

export function PositionLine({ p }: { p: PositionRow }) {
  return (
    <li className={LINE}>
      <PairIcon a={p.pair[0]} b={p.pair[1]} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-base leading-5 font-semibold">
          <Link href={`/lock/${p.id}`} className={STRETCH}>
            {p.pair[0].symbol} / {p.pair[1].symbol}
          </Link>
        </p>
        <p className="mt-1 text-sm leading-5 text-ink-2">{p.holds ?? "Its amounts could not be read"}</p>
        <p className="mt-1 text-xs leading-4 text-ink-3">
          {p.kind} position {p.tokenId.toString()} · <Opens permanent={p.permanent} unlockTime={p.unlockTime} /> · <span className="whitespace-nowrap">by {shortAddress(p.by)}</span>
        </p>
        {p.hook && <p className="mt-1 text-xs leading-4 text-warn">This pool has a hook: code that runs on every trade and withdrawal.</p>}
      </div>
      <span className="hidden sm:block">
        <KeyChip quantum />
      </span>
      {p.tx && <TxLink tx={p.tx} />}
    </li>
  );
}

/** A locked pool on its coin's page. Nearly all of a pool can be locked while the pool is almost empty, so what it holds stands beside the share. */
export const PoolRow = ({ p, lead = false }: { p: PoolLock; /** it stands alone at the top, as the answer */ lead?: boolean }) => (
  <div className="flex items-center gap-3">
    {!lead && <PairIcon a={p.pair[0]} b={p.pair[1]} />}
    <div className="min-w-0 flex-1">
      <p className={lead ? "text-xl leading-7 font-semibold" : "text-base leading-5 font-semibold"}>{poolLine(p)}</p>
      <p className="mt-1 text-sm leading-5 text-ink-2">
        {p.holds ? `The whole pool holds ${p.holds}: ` : "The pool holds "}{fmtPercent(p.share)} of supply.
      </p>
    </div>
    <a className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-2 hover:text-ink" href={explorerUrl(p.pool)} target="_blank" rel="noopener noreferrer">
      Pool <ArrowSquareOut size={14} aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  </div>
);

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
          {" · "}
          <span className="whitespace-nowrap">by {r.ours ? "the Q-Lock team" : shortAddress(r.by)}</span>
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
  const { rows, busiest, scanned, positions, vault, complete, block } = await readBoard();
  return (
    <div>
      {!complete && rows.length > 0 && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-control bg-panel px-4 py-3 text-ink-2">
          <WarningCircle size={16} className="shrink-0 text-warn" aria-hidden="true" />
          One of the lock sources did not answer, so this list may be missing locks. Reload in a minute.
        </p>
      )}
      <Busiest coins={busiest} />
      <BoardGrid rows={rows} failed={!complete} made={vault ? vault.total : null} />
      <details className="mt-3 text-sm leading-5 text-ink-2">
        <summary className="fold inline-flex min-h-11 cursor-pointer items-center hover:text-ink md:min-h-8">How this list is made</summary>
        <div className="grid max-w-[65ch] gap-2 pt-1 pb-2">
          <p>
            It holds every coin with {MIN_PERCENT}% or more of supply locked for {MIN_DAYS} days or longer in Q-Lock or PinkLock. A locked pool is not supply: it is on the coin&apos;s own page, when PotatoSwap or XLayerSwap confirms the pool. Your coin is not here? Type it in the field above.
          </p>
          <p>A share is red from {MIN_PERCENT}% of supply up, when it sits unlocked in a wallet we read. We read the wallets behind the locks, and for a coin with no lock the wallet that launched it. A dev can hold more elsewhere.</p>
          {scanned && block !== null && (
            <p>
              Read at block {block.toLocaleString("en-US")}: {scanned.records.toLocaleString("en-US")} PinkLock records for {scanned.tokens.toLocaleString("en-US")} tokens, {scanned.most.toLocaleString("en-US")} of them for a single one.
            </p>
          )}
          <p>Busiest means most traded over 24 hours in GeckoTerminal&apos;s list of X Layer pools, without dollars, wrapped majors and tokenised stocks.</p>
        </div>
      </details>
      {vault && vault.rows.length > 0 && (
        <section aria-labelledby="own" className="mt-10">
          <div className="mb-2 flex flex-wrap items-center gap-x-4">
            <h2 id="own" className="text-base font-semibold">
              Latest Q-Locks
            </h2>
            <p className="text-sm text-ink-3">
              {vault.total.toString()} made so far, read at block {vault.block.toLocaleString("en-US")}
            </p>
            <div className="md:ml-auto">
              <VaultLine vault={vault.address} />
            </div>
          </div>
          <ul className="-mx-3">
            {vault.rows.map((r) => (
              <VaultLock key={r.id.toString()} r={r} />
            ))}
          </ul>
        </section>
      )}
      {positions.length > 0 && (
        <section aria-labelledby="positions" className="mt-10">
          <h2 id="positions" className="mb-2 text-base font-semibold">
            Locked liquidity
          </h2>
          <ul className="-mx-3">
            {positions.map((p) => (
              <PositionLine key={p.key} p={p} />
            ))}
          </ul>
        </section>
      )}
      <Why name={vault?.key?.name} publicKey={vault?.key?.publicKey} />
    </div>
  );
}

export function BoardSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <p className="sr-only">Reading the locks on X Layer</p>
      <div className="grid grid-cols-2 gap-4 md:flex md:gap-16">
        <div className="skeleton h-20 md:w-96" />
        <div className="skeleton h-20 md:w-56" />
      </div>
      <div className="mt-4 mb-8 grid grid-cols-2 gap-2 md:grid-cols-5">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className={`h-19 rounded-control bg-panel md:h-21 ${i > 5 ? "max-md:hidden" : ""}`} />
        ))}
      </div>
      <div className="overflow-hidden rounded-panel">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex h-24 items-center gap-3 border-b border-line bg-panel px-4 md:h-15">
            <div className="skeleton h-9 w-9" />
            <div className="skeleton h-4 w-28" />
            <div className="skeleton ml-auto h-4 w-20" />
            <div className="skeleton h-4 w-20 max-sm:hidden" />
          </div>
        ))}
      </div>
    </div>
  );
}
