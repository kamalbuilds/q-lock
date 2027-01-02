import { ArrowSquareOut, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { txUrl } from "./address";
import { BoardGrid } from "./board-grid";
import { TimeLeft } from "./countdown";
import { fmtDate } from "./format";
import { KeyChip } from "./key-chip";
import { KeyCompare } from "./key-compare";
import { isoOf, MIN_DAYS, MIN_PERCENT } from "./proof";
import { LockedToken, PairIcon, TokenIcon } from "./token-icon";
import { readBoard, type PositionRow, type VaultRow } from "./vault-data";
import { VaultLine } from "./vault-line";

/** The argument of the whole product beside the headline: the two keys at one scale. */
export async function HeroKeys() {
  const { vault, rows, complete } = await readBoard();
  const key = vault?.key ?? null;
  return (
    <section aria-labelledby="keys" className="rounded-panel bg-ice-panel p-4 md:p-6">
      <h2 id="keys" className="mb-4 text-base leading-6 font-bold md:mb-5 md:text-xl md:leading-7">
        Steal the dev&apos;s wallet and you can open an ordinary lock. <span className="text-ice">You can&apos;t open a Q-Lock.</span>
      </h2>
      <KeyCompare publicKey={key?.publicKey} name={key ? `Key of the ${key.name} Q-Lock` : undefined} />
      {vault && complete && !rows.some((r) => r.quantum >= MIN_PERCENT) && <p className="mt-3 text-sm font-semibold text-ice">No coin has one yet. Yours would be the first.</p>}
    </section>
  );
}

/** The busiest coins as padlocks, open unless a lock was found. Left out when any of it could not be read. */
export async function Busiest() {
  const { busiest, block } = await readBoard();
  if (!busiest.length) return null;
  const open = busiest.filter((c) => !c.locked).length;
  return (
    <section aria-labelledby="busiest" className="mt-10 md:mt-14">
      <h2 id="busiest" className="text-xl leading-7 font-bold md:text-[28px] md:leading-9 md:tracking-[-0.02em]">
        {open === busiest.length ? (
          <>
            <span className="text-down">None</span> of X Layer&apos;s {open} busiest coins has a supply lock we can find
          </>
        ) : (
          <>
            <span className="text-down">{open}</span> of X Layer&apos;s {busiest.length} busiest coins {open === 1 ? "has" : "have"} no supply lock we can find
          </>
        )}
      </h2>
      <ul className="mt-5 grid grid-cols-5 gap-x-2 gap-y-4 sm:grid-cols-10">
        {busiest.map((c) => (
          <li key={c.token} className="relative flex min-w-0 flex-col items-center gap-2 rounded-control py-1 hover:bg-panel">
            <LockedToken address={c.token} symbol={c.symbol} kind={c.locked ? "wallet" : "none"} state={c.locked ? "locked" : "not_locked"} size={48} />
            <Link href={`/t/${c.token}`} prefetch={false} className="w-full truncate text-center text-xs leading-4 font-medium after:absolute after:inset-0">
              {c.symbol}
              <span className="sr-only">{c.locked ? ", locked" : ", no lock found"}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-lg text-sm leading-5 text-ink-3">
        Busiest: most traded over 24 hours in GeckoTerminal&apos;s list of X Layer pools, leaving out dollars, wrapped majors and tokenised stocks. Locked: {MIN_PERCENT}% of supply or more, for {MIN_DAYS} days or longer, in Q-Lock or PinkLock
        {block !== null && `, read at block ${block.toLocaleString("en-US")}`}.
      </p>
    </section>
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

const LINE = "relative flex min-h-18 items-center gap-3 rounded-control px-3 transition-colors hover:bg-panel";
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
  const { rows, positions, vault, complete } = await readBoard();
  return (
    <div className="mt-10 md:mt-14">
      {!complete && rows.length > 0 && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-control bg-panel px-4 py-3 text-ink-2">
          <WarningCircle size={16} className="shrink-0 text-warn" aria-hidden="true" />
          One of the lock sources did not answer, so this list may be missing locks. Reload in a minute.
        </p>
      )}
      <BoardGrid rows={rows} failed={!complete} />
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
    </div>
  );
}

export function BoardSkeleton() {
  return (
    <div role="status" aria-busy="true" className="mt-10 md:mt-14">
      <p className="sr-only">Reading the locks on X Layer</p>
      <div className="mb-4 flex h-11 items-center">
        <div className="skeleton h-5 w-48" />
      </div>
      <div className="grid gap-2 md:grid-cols-2 md:gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="skeleton h-22 !rounded-panel md:h-60" />
        ))}
      </div>
    </div>
  );
}
