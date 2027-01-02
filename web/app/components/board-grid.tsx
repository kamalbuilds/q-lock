"use client";

import { Key, LockKey, ShieldCheck, WarningCircle } from "@phosphor-icons/react";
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

/** A coin as its own padlock. Big is for the rows at the top of the ranking. */
function Tile({ r, rank, big = false, span = "" }: { r: BoardRow; rank: number; big?: boolean; span?: string }) {
  const name = r.symbol ?? r.name ?? shortAddress(r.token);
  const quantum = r.quantum * 2 >= r.percent;
  const mixed = r.quantum > 0 && r.quantum < r.percent;
  return (
    <li className={`group relative flex min-w-0 flex-col rounded-panel p-4 transition-colors md:p-5 ${quantum ? "bg-ice-panel hover:bg-ice-panel-hover" : "bg-panel hover:bg-raised"} ${big ? "col-span-2" : span}`}>
      <div className={`flex gap-4 ${big ? "items-center md:gap-6" : "max-md:flex-col max-md:gap-3"}`}>
        <span className={big ? "max-md:hidden" : "hidden"}>
          <LockedToken address={r.token} symbol={r.symbol} kind={quantum ? "quantum" : "wallet"} state="locked" size={104} />
        </span>
        <span className={big ? "md:hidden" : ""}>
          <LockedToken address={r.token} symbol={r.symbol} kind={quantum ? "quantum" : "wallet"} state="locked" size={big ? 72 : 56} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 text-base leading-5 font-semibold">
            <h3 className="min-w-0 truncate">
            <Link href={`/t/${r.token}`} prefetch={false} className="after:absolute after:inset-0 after:rounded-panel focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ice">
              {name}
            </Link>
            </h3>
            <span className="ml-auto text-sm font-medium text-ink-3">
              <span className="sr-only">Rank </span>
              {rank}
            </span>
          </div>
          <p className={`mt-1 font-bold tracking-[-0.02em] ${big ? "text-[40px] leading-11 md:text-[56px] md:leading-14" : "text-2xl leading-8 md:text-[32px] md:leading-9"} ${quantum ? "text-ice" : ""}`}>{fmtPercent(r.percent)}</p>
          <p className="truncate font-mono text-xs leading-4 text-ink-3">{shortAddress(r.token)}</p>
        </div>
      </div>
      <div className="mt-auto pt-4">
        <SupplyBar quantum={r.quantum} wallet={r.percent - r.quantum} />
        <p className="mt-3 flex flex-wrap justify-between gap-x-3 text-sm leading-5">
          {r.nearest === null ? (
            <span>Locked for good</span>
          ) : (
            <>
              <span>
                <TimeLeft until={Number(r.nearest)} /> left
              </span>
              <span className="text-ink-3">{fmtDate(isoOf(r.nearest))}</span>
            </>
          )}
        </p>
        <div className="mt-3 flex min-h-8 items-center justify-between gap-2">
          <span className={`inline-flex min-w-0 items-center gap-1 text-xs leading-4 font-medium ${r.quantum > 0 ? "text-ice" : "text-steel"}`}>
            {r.quantum > 0 ? <ShieldCheck size={14} weight="fill" className="shrink-0" aria-hidden="true" /> : <Key size={14} weight="fill" className="shrink-0" aria-hidden="true" />}
            {mixed ? `${fmtPercent(r.quantum)} needs a post-quantum key` : quantum ? "Post-quantum key only" : "Opens with wallet key"}
          </span>
          <a className="btn btn-secondary relative z-1 !min-h-8 !px-3 group-hover:bg-line-strong max-md:hidden" href={okxBuyUrl(r.token)} target="_blank" rel="noopener noreferrer" aria-label={`Buy ${name} on OKX DEX, opens in a new tab`}>
            Buy
          </a>
        </div>
        {big && r.value !== null && <p className="sr-only">Worth {fmtUsd(r.value)}</p>}
      </div>
    </li>
  );
}

/** Stretches the last tiles so a row never ends in a hole: two columns on phones, four on desktop. free is how many follow a full row. */
function spanOf(i: number, n: number, free: number): string {
  const phone = free % 2 === 1 && i === n - 1 ? "col-span-2" : "";
  const over = free % 4;
  const wide = (over === 2 && i >= n - 2) || (over === 3 && i === n - 1) ? "lg:col-span-2" : over === 1 && i === n - 1 ? "lg:col-span-4" : "lg:col-span-1";
  return `${phone} ${wide}`;
}

const GRID = "grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-4";

/** lead is the tile the page argues with: what a post-quantum lock is and how to get one. */
export function BoardGrid({ rows, failed, lead }: { rows: BoardRow[]; /** a lock source did not answer */ failed: boolean; lead: ReactNode }) {
  const [order, setOrder] = useState<Order>("share");
  const { quantum, wallet, thin } = groups(rows, order);
  const main = [...quantum, ...wallet];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-xl font-bold">Locked coins, ranked</h2>
        <div className="seg -mx-1 max-w-full overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Order">
          {ORDERS.map((o) => (
            <button key={o.id} type="button" aria-pressed={order === o.id} onClick={() => setOrder(o.id)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <ol className={GRID}>
        <li className="col-span-2 lg:row-span-2">{lead}</li>
        {main.map((r, i) => (
          <Tile key={r.token} r={r} rank={i + 1} big={i === 0} span={i > 2 ? spanOf(i, main.length, main.length - 3) : ""} />
        ))}
        {!main.length && (
          <li className="col-span-2 flex min-h-64 flex-col items-center justify-center rounded-panel bg-panel p-6 text-center">
            {failed ? <WarningCircle size={32} className="text-warn" aria-hidden="true" /> : <LockKey size={32} className="text-ink-3" aria-hidden="true" />}
            <p className="mt-3 text-base font-semibold">{failed ? "X Layer did not answer" : "Rank 1 is open"}</p>
            <p className="mt-1 max-w-sm text-ink-2">{failed ? "The locks could not be read, so there is nothing to rank yet. Reload in a minute." : `A coin ranks here with ${MIN_PERCENT}% or more of supply locked for ${MIN_DAYS} days or longer.`}</p>
          </li>
        )}
      </ol>
      {thin.length > 0 && (
        <section aria-labelledby="thin" className="mt-10">
          <h2 id="thin" className="text-base font-semibold">
            Locked, with less than {fmtUsd(REAL_POOL)} to trade against
          </h2>
          <p className="mt-1 mb-4 text-ink-2">The lock is real. Selling into a pool this small moves the price a lot.</p>
          <ol className={GRID}>
            {thin.map((r, i) => (
              <Tile key={r.token} r={r} rank={main.length + i + 1} span={spanOf(i, thin.length, thin.length)} />
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
