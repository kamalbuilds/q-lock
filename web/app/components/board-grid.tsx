"use client";

import { Key, LockKey, MagnifyingGlass, ShieldCheck, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { okxBuyUrl, shortAddress } from "./address";
import { groups, REAL_POOL, type Order } from "./arrange";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtPercent, fmtUsd } from "./format";
import { isoOf, MIN_DAYS, MIN_PERCENT } from "./proof";
import { SupplyBar } from "./supply-bar";
import { LockedToken } from "./token-icon";
import type { BoardRow } from "./vault-data";

const ORDERS: { id: Order; label: string }[] = [
  { id: "share", label: "Most locked" },
  { id: "longest", label: "Longest" },
  { id: "soonest", label: "Opens soonest" },
  { id: "value", label: "Value" },
];

/** What one tile speaks for: the part behind the post-quantum key in that list, everything locked in the others. */
type Part = { share: number; opens: bigint | null; quantum: boolean };
const partOf = (r: BoardRow, quantum: boolean): Part => (quantum ? { share: r.quantum, opens: r.quantumNearest, quantum } : { share: r.percent, opens: r.nearest, quantum });

const On = ({ at }: { at: bigint }) => <span className="whitespace-nowrap">{fmtDate(isoOf(at))}</span>;
const KeyMark = ({ quantum }: { quantum: boolean }) =>
  quantum ? <ShieldCheck size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" /> : <Key size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />;

/** The two questions the page opens with, answered for the locked part of one coin. */
function Answers({ part }: { part: Part }) {
  const line = "grid grid-cols-[52px_minmax(0,1fr)] text-sm leading-5";
  return (
    <dl className="mt-3 grid gap-1">
      <div className={line}>
        <dt className="text-ink-3">Dev</dt>
        <dd>
          Can&apos;t sell this {fmtPercent(part.share)} {part.opens === null ? "ever" : <>until <On at={part.opens} /></>}
        </dd>
      </div>
      <div className={line}>
        <dt className="text-ink-3">Hacker</dt>
        <dd className={`flex items-start gap-1 ${part.quantum ? "text-ice" : "text-steel"}`}>
          <KeyMark quantum={part.quantum} /> {part.quantum ? "Needs the dev's key file" : "Needs the dev's wallet"}
        </dd>
      </div>
    </dl>
  );
}

type TileProps = { r: BoardRow; part: Part; rank?: number; /** another coin here has the same ticker */ twin: boolean; big?: boolean; className?: string };

/** A coin as its own padlock: a tile on a desktop, a row on a phone. */
function Tile({ r, part, rank, twin, big = false, className = "" }: TileProps) {
  const name = r.symbol ?? r.name ?? shortAddress(r.token);
  const { quantum } = part;
  const lock = (size: number) => <LockedToken address={r.token} symbol={r.symbol} kind={quantum ? "quantum" : "wallet"} state="locked" size={size} />;
  const tone = quantum ? "text-ice" : "";
  const link = (
    <Link href={`/t/${r.token}`} prefetch={false} className="after:absolute after:inset-0 after:rounded-panel focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ice">
      {name}
    </Link>
  );
  const under = (
    <p className="flex flex-wrap gap-x-2 text-xs leading-4 text-ink-3">
      <span className="font-mono">{shortAddress(r.token)}</span>
      {r.value !== null && !quantum && <span>{fmtUsd(r.value)}</span>}
    </p>
  );
  const warn = twin && <p className="mt-1 text-xs leading-4 text-warn">Another coin uses this ticker</p>;
  const more = quantum && r.percent > r.quantum && <p className="mt-2 text-xs leading-4 text-ink-2">{fmtPercent(r.percent - r.quantum)} more is behind a wallet key</p>;
  return (
    <li className={`group relative min-w-0 rounded-panel transition-colors ${quantum ? "bg-ice-panel hover:bg-ice-panel-hover" : "bg-panel hover:bg-raised"} ${className}`}>
      <div className="flex items-center gap-3 p-3 md:hidden">
        {lock(44)}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base leading-5 font-semibold">{link}</h3>
          {under}
          <p className={`mt-1 flex items-start gap-1 text-xs leading-5 ${quantum ? "text-ice" : "text-steel"}`}>
            <KeyMark quantum={quantum} /> {quantum ? "Opens with a key file" : "Opens with a wallet"}
          </p>
          {warn}
        </div>
        <div className="shrink-0 text-right">
          <p className={`text-2xl leading-7 font-bold tracking-[-0.02em] ${tone}`}>{fmtPercent(part.share)}</p>
          <p className="mt-1 text-xs leading-4">{part.opens === null ? "for good" : <TimeLeft until={Number(part.opens)} />}</p>
          {part.opens !== null && <p className="text-xs leading-4 text-ink-3"><On at={part.opens} /></p>}
        </div>
      </div>

      <div className="flex h-full flex-col p-5 max-md:hidden">
        <div className={`flex ${big ? "items-center gap-6" : "gap-4"}`}>
          {lock(big ? 104 : 56)}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base leading-5 font-semibold">{link}</h3>
            <p className={`mt-1 font-bold tracking-[-0.02em] ${big ? "text-[56px] leading-14" : "text-[32px] leading-9"} ${tone}`}>{fmtPercent(part.share)}</p>
            {under}
            {warn}
          </div>
          <div className="flex shrink-0 flex-col items-end justify-between self-stretch">
            <span className="text-sm font-medium text-ink-3">
              {rank !== undefined && <span className="sr-only">Rank </span>}
              {rank}
            </span>
            <a className="btn btn-secondary relative z-1 !min-h-8 !px-3 group-hover:bg-line-strong" href={okxBuyUrl(r.token)} target="_blank" rel="noopener noreferrer" aria-label={`Buy ${name} on OKX DEX, opens in a new tab`}>
              Buy
            </a>
          </div>
        </div>
        <div className="mt-auto pt-4">
          <SupplyBar quantum={r.quantum} wallet={r.percent - r.quantum} />
          <Answers part={part} />
          {more}
        </div>
      </div>
    </li>
  );
}

const GRID = "grid gap-2 md:grid-cols-2 md:gap-3 lg:grid-cols-4";

/** Beside the lead tile there is a block two wide and two high: one coin fills it, two share it, from three on the first is the wide one. */
const beside = (i: number, n: number) => (i === 0 && n === 1 ? "md:col-span-2 lg:row-span-2" : i === 0 || (i === 1 && n === 2) ? "md:col-span-2" : "");

/** What it means when a coin is missing from the list. It takes what is left of the last row. */
function NotHere({ taken }: { taken: number }) {
  const left = 4 - (taken % 4);
  return (
    <li className={`md:col-span-2 flex flex-col justify-center rounded-panel border border-line p-4 md:p-5 ${left === 1 ? "lg:col-span-1" : left === 2 ? "lg:col-span-2" : left === 3 ? "lg:col-span-3" : "lg:col-span-4"}`}>
      <p className="text-base leading-6 font-semibold">Your coin is not here?</p>
      <p className="mt-1 mb-4 max-w-md text-ink-2">Then we found no lock on {MIN_PERCENT}% or more of it, in Q-Lock or PinkLock. Nothing here stops its dev from selling.</p>
      <div>
        <button type="button" className="btn btn-secondary" onClick={() => document.querySelector<HTMLInputElement>('header input')?.focus()}>
          <MagnifyingGlass size={16} aria-hidden="true" /> Check a coin
        </button>
      </div>
    </li>
  );
}

/** lead is the tile the page argues with: what a post-quantum lock is and how to get one. */
export function BoardGrid({ rows, failed, lead }: { rows: BoardRow[]; /** a lock source did not answer */ failed: boolean; lead: ReactNode }) {
  const [order, setOrder] = useState<Order>("share");
  const { quantum, wallet, thin } = groups(rows, order);
  // next to the lead sit the post-quantum locks once there are any, and the wallet-key ranking until then
  const first = quantum.length ? quantum : wallet;
  const second = quantum.length ? wallet : [];
  const count = new Map<string, number>();
  for (const r of rows) if (r.symbol) count.set(r.symbol.toLowerCase(), (count.get(r.symbol.toLowerCase()) ?? 0) + 1);
  const twin = (r: BoardRow) => (count.get(r.symbol?.toLowerCase() ?? "") ?? 0) > 1;
  const notHere = !failed && rows.length > 0;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-xl font-bold">{quantum.length ? "Locked with a post-quantum key" : "Locked coins, ranked"}</h2>
        <div className="seg -mx-1 max-w-full overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Order">
          {ORDERS.map((o) => (
            <button key={o.id} type="button" aria-pressed={order === o.id} onClick={() => setOrder(o.id)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <ol className={GRID}>
        <li className="md:col-span-2 lg:row-span-2">{lead}</li>
        {first.map((r, i) => (
          <Tile key={r.token} r={r} part={partOf(r, quantum.length > 0)} rank={i + 1} twin={twin(r)} big={i === 0} className={beside(i, first.length)} />
        ))}
        {!first.length && (
          <li className="md:col-span-2 flex min-h-64 flex-col items-center justify-center rounded-panel bg-panel p-6 text-center lg:row-span-2">
            {failed ? <WarningCircle size={32} className="text-warn" aria-hidden="true" /> : <LockKey size={32} className="text-ink-3" aria-hidden="true" />}
            <p className="mt-3 text-base font-semibold">{failed ? "X Layer did not answer" : "Rank 1 is open"}</p>
            <p className="mt-1 max-w-sm text-ink-2">{failed ? "The locks could not be read, so there is nothing to rank yet. Reload in a minute." : `A coin ranks here with ${MIN_PERCENT}% or more of supply locked for ${MIN_DAYS} days or longer.`}</p>
          </li>
        )}
        {notHere && !second.length && first.length > 2 && <NotHere taken={first.length - 3} />}
      </ol>
      {second.length > 0 && (
        <section aria-labelledby="wallet" className="mt-10">
          <h2 id="wallet" className="mb-4 text-xl font-bold">
            Locked with a wallet key
          </h2>
          <ol className={GRID}>
            {second.map((r, i) => (
              <Tile key={r.token} r={r} part={partOf(r, false)} rank={i + 1} twin={twin(r)} />
            ))}
            {notHere && <NotHere taken={second.length} />}
          </ol>
        </section>
      )}
      {thin.length > 0 && (
        <section aria-labelledby="thin" className="mt-10">
          <h2 id="thin" className="text-base font-semibold">
            Locked, with less than {fmtUsd(REAL_POOL)} to trade against
          </h2>
          <p className="mt-1 mb-4 text-ink-2">Not ranked. Selling into a pool this small moves the price a lot.</p>
          <ol className={GRID}>
            {thin.map((r) => (
              <Tile key={r.token} r={r} part={partOf(r, false)} twin={twin(r)} />
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
