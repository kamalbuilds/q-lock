"use client";

import { CaretRight, Key, LockKey, MagnifyingGlass, ShieldCheck, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { shortAddress } from "./address";
import { groups, REAL_POOL, type Order } from "./arrange";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtPercent, fmtUsd } from "./format";
import { isoOf, MIN_DAYS, MIN_PERCENT, type Held } from "./proof";
import { SupplyBar } from "./supply-bar";
import { LockedToken } from "./token-icon";
import type { BoardRow } from "./vault-data";

const ORDERS: { id: Order; label: string }[] = [
  { id: "share", label: "Most locked" },
  { id: "longest", label: "Longest" },
  { id: "soonest", label: "Opens soonest" },
];

/** Dollars under which a lock's value says nothing worth printing. */
const WORTH_SAYING = 100;

/** What one tile speaks for: the part in Q-Lock in that list, everything locked in the others. */
type Part = { share: number; opens: bigint | null; quantum: boolean };
const partOf = (r: BoardRow, quantum: boolean): Part => (quantum ? { share: r.quantum, opens: r.quantumNearest, quantum } : { share: r.percent, opens: r.nearest, quantum });

const KeyMark = ({ quantum }: { quantum: boolean }) => (quantum ? <ShieldCheck size={16} weight="fill" className="shrink-0" aria-hidden="true" /> : <Key size={16} weight="fill" className="shrink-0" aria-hidden="true" />);

/** The rest of the answer to "can the dev dump": what the locking wallet has outside the lock. */
const Loose = ({ held }: { held: Held | null }) =>
  held === null ? null : held.percent < 0.01 ? (
    <span className="text-ink-2">Nothing else in {held.wallets > 1 ? `the ${held.wallets} locking wallets` : "the same wallet"}</span>
  ) : (
    <>
      <span className="font-semibold text-down">{fmtPercent(held.percent)}</span> more in {held.wallets > 1 ? `the ${held.wallets} locking wallets` : "the same wallet"}, not locked
    </>
  );

type TileProps = { r: BoardRow; part: Part; rank?: number; /** another coin here has the same ticker */ twin: boolean };

/** A coin as its own padlock: a tile on a desktop, a row on a phone. */
function Tile({ r, part, rank, twin }: TileProps) {
  const name = r.symbol ?? r.name ?? shortAddress(r.token);
  const { quantum } = part;
  const locker = quantum ? "Q-Lock" : r.lockers.join(" and ");
  const lock = (size: number) => <LockedToken address={r.token} symbol={r.symbol} kind={quantum ? "quantum" : "wallet"} state="locked" size={size} />;
  const tone = quantum ? "text-ice" : "";
  const link = (
    <Link href={`/t/${r.token}`} prefetch={false} className="after:absolute after:inset-0 after:rounded-panel focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ice">
      {name}
    </Link>
  );
  const chip = (
    <span className={`chip ${quantum ? "chip-quantum" : "chip-wallet"}`}>
      <KeyMark quantum={quantum} /> {locker}
    </span>
  );
  const warn = twin && <p className="mt-1 text-xs leading-4 text-warn">Another coin uses this ticker</p>;
  const more = quantum && r.percent > r.quantum && `${fmtPercent(r.percent - r.quantum)} more on PinkLock, behind a wallet key`;
  return (
    <li className={`relative min-w-0 rounded-panel transition-colors ${quantum ? "bg-ice-panel hover:bg-ice-panel-hover" : "bg-panel hover:bg-raised"}`}>
      <div className="p-4 md:hidden">
        <div className="flex items-center gap-3">
          {lock(44)}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base leading-5 font-semibold">{link}</h3>
            <p className="mt-1">{chip}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className={`text-2xl leading-7 font-bold tracking-[-0.02em] ${tone}`}>{fmtPercent(part.share)}</p>
            <p className="text-sm leading-5 text-ink-2">{part.opens === null ? "for good" : <TimeLeft until={Number(part.opens)} />}</p>
          </div>
        </div>
        <p className={`mt-2 text-sm leading-5 ${quantum ? "text-ice" : ""}`}>{quantum ? "A stolen wallet can't open it" : "A stolen wallet opens it"}</p>
        <p className="text-sm leading-5">
          <Loose held={r.held} />
        </p>
        {more && <p className="text-sm leading-5 text-ink-2">{more}</p>}
        {warn}
      </div>

      <div className="flex h-full flex-col p-5 max-md:hidden">
        <div className="flex gap-4">
          {lock(56)}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="truncate text-base leading-5 font-semibold">{link}</h3>
              {rank !== undefined && (
                <span className="text-sm font-medium text-ink-3">
                  <span className="sr-only">Rank </span>
                  {rank}
                </span>
              )}
            </div>
            <p className={`mt-1 text-[32px] leading-9 font-bold tracking-[-0.02em] ${tone}`}>{fmtPercent(part.share)}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2">
              {chip}
              {r.value !== null && !quantum && r.value >= WORTH_SAYING && <span className="text-xs text-ink-2">{fmtUsd(r.value)} locked</span>}
            </p>
            {warn}
          </div>
        </div>
        <div className="mt-auto pt-4">
          <SupplyBar quantum={r.quantum} wallet={r.percent - r.quantum} held={r.held?.percent ?? 0} />
          <p className="mt-3 flex flex-wrap justify-between gap-x-3 text-sm leading-5">
            <span>{part.opens === null ? "Shut for good" : `Shut until ${fmtDate(isoOf(part.opens))}`}</span>
            {part.opens !== null && (
              <span className="text-ink-3">
                <TimeLeft until={Number(part.opens)} />
              </span>
            )}
          </p>
          <p className="mt-1 text-sm leading-5">
            <Loose held={r.held} />
          </p>
          {more && <p className="mt-1 text-sm leading-5 text-ink-2">{more}</p>}
        </div>
      </div>
    </li>
  );
}

const GRID = "grid gap-2 md:grid-cols-2 md:gap-3 lg:grid-cols-4";

const rest = (taken: number) => ["lg:col-span-4", "lg:col-span-3", "lg:col-span-2", "lg:col-span-1"][taken % 4];

/** The open place after the last Q-Lock. */
const YoursNext = ({ taken }: { taken: number }) => (
  <li className={`flex flex-col justify-center rounded-panel border border-dashed border-ice/50 p-4 md:p-5 ${rest(taken)}`}>
    <p className="text-base leading-6 font-semibold text-ice">Your coin next</p>
    <p className="mt-1 mb-4 max-w-md text-ink-2">
      {MIN_PERCENT}% of supply or more, for {MIN_DAYS} days or longer, and it ranks here.
    </p>
    <div>
      <Link href="/lock" className="btn btn-primary">
        <ShieldCheck size={16} weight="fill" aria-hidden="true" /> Lock my supply
      </Link>
    </div>
  </li>
);

/** What it means when a coin is missing from the list. It takes what is left of the last row. */
function NotHere({ taken }: { taken: number }) {
  return (
    <li className={`flex flex-col justify-center rounded-panel border border-line p-4 md:p-5 ${rest(taken)}`}>
      <p className="text-base leading-6 font-semibold">Your coin is not here?</p>
      <p className="mt-1 mb-4 max-w-md text-ink-2">
        Then we found no lock on {MIN_PERCENT}% or more of it. Nothing in Q-Lock or PinkLock stops its dev from selling.
      </p>
      <div>
        <button type="button" className="btn btn-secondary" onClick={() => document.querySelector<HTMLInputElement>("input[role=combobox]")?.focus()}>
          <MagnifyingGlass size={16} aria-hidden="true" /> Check a coin
        </button>
      </div>
    </li>
  );
}

export function BoardGrid({ rows, failed }: { rows: BoardRow[]; /** a lock source did not answer */ failed: boolean }) {
  const [order, setOrder] = useState<Order>("share");
  const { quantum, wallet, thin } = groups(rows, order);
  const count = new Map<string, number>();
  for (const r of rows) if (r.symbol) count.set(r.symbol.toLowerCase(), (count.get(r.symbol.toLowerCase()) ?? 0) + 1);
  const twin = (r: BoardRow) => (count.get(r.symbol?.toLowerCase() ?? "") ?? 0) > 1;
  const others = wallet.length + thin.length;
  const orders = (
    <div className="seg -mx-1 max-w-full overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Order">
      {ORDERS.map((o) => (
        <button key={o.id} type="button" aria-pressed={order === o.id} onClick={() => setOrder(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
  if (!rows.length)
    return (
      <div className="flex min-h-64 flex-col items-center justify-center rounded-panel bg-panel p-6 text-center">
        {failed ? <WarningCircle size={32} className="text-warn" aria-hidden="true" /> : <LockKey size={32} className="text-ink-3" aria-hidden="true" />}
        <p className="mt-3 text-base font-semibold">{failed ? "X Layer did not answer" : "Rank 1 is open"}</p>
        <p className="mt-1 max-w-sm text-ink-2">{failed ? "The locks could not be read, so there is nothing to rank yet. Reload in a minute." : `A coin ranks here with ${MIN_PERCENT}% or more of supply locked for ${MIN_DAYS} days or longer.`}</p>
      </div>
    );
  return (
    <>
      {quantum.length > 0 && (
        <section aria-labelledby="quantum" className="mb-10">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <h2 id="quantum" className="text-xl leading-7 font-bold text-ice">
                {quantum.length} {quantum.length === 1 ? "coin" : "coins"} in Q-Lock
              </h2>
              <p className="text-ink-2">A stolen wallet opens none of these.</p>
            </div>
            {orders}
          </div>
          <ol className={GRID}>
            {quantum.map((r, i) => (
              <Tile key={r.token} r={r} part={partOf(r, true)} rank={i + 1} twin={twin(r)} />
            ))}
            <YoursNext taken={quantum.length} />
          </ol>
        </section>
      )}
      {others > 0 && (
        <section aria-labelledby="wallet">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <h2 id="wallet" className="text-xl leading-7 font-bold">
                {others} {others === 1 ? "coin" : "coins"} locked on PinkLock
              </h2>
              <p className="text-ink-2">PinkLock is a different locker. On the day one of these opens, a stolen wallet is enough to take it.</p>
            </div>
            {!quantum.length && orders}
          </div>
          <ol className={GRID}>
            {wallet.map((r, i) => (
              <Tile key={r.token} r={r} part={partOf(r, false)} rank={i + 1} twin={twin(r)} />
            ))}
            {!failed && <NotHere taken={wallet.length} />}
          </ol>
          {thin.length > 0 && (
            <details className="group mt-3">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-panel bg-panel px-5 py-3 font-semibold hover:bg-raised [&::-webkit-details-marker]:hidden">
                <CaretRight size={14} weight="bold" className="shrink-0 group-open:rotate-90" aria-hidden="true" />
                {thin.length} more with under {fmtUsd(REAL_POOL)} to trade against, not ranked
              </summary>
              <ol className={`mt-3 ${GRID}`}>
                {thin.map((r) => (
                  <Tile key={r.token} r={r} part={partOf(r, false)} twin={twin(r)} />
                ))}
              </ol>
            </details>
          )}
        </section>
      )}
    </>
  );
}
