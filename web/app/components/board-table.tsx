"use client";

import { ArrowDown, CaretRight } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { shortAddress } from "./address";
import { TimeLeft } from "./countdown";
import { fmtChange, fmtDate, fmtPercent, fmtUsd } from "./format";
import { KeyChip } from "./key-chip";
import { isoOf } from "./proof";
import { SupplyBar } from "./supply-bar";
import { TokenIcon } from "./token-icon";
import type { BoardRow } from "./vault-data";

type Sort = "liquidity" | "value" | "percent" | "nearest";
type Filter = "all" | "quantum" | "wallet";
const SORTS: { id: Sort; short: string }[] = [
  { id: "liquidity", short: "Liquidity" },
  { id: "value", short: "Value" },
  { id: "percent", short: "Share" },
  { id: "nearest", short: "Unlocks soonest" },
];
const by: Record<Sort, (a: BoardRow, b: BoardRow) => number> = {
  liquidity: (a, b) => (b.liquidity ?? -1) - (a.liquidity ?? -1) || b.percent - a.percent,
  value: (a, b) => (b.value ?? -1) - (a.value ?? -1) || b.percent - a.percent,
  percent: (a, b) => b.percent - a.percent,
  nearest: (a, b) => (a.nearest === b.nearest ? 0 : a.nearest === null ? 1 : b.nearest === null ? -1 : a.nearest < b.nearest ? -1 : 1),
};
const COLS = "md:grid md:grid-cols-[28px_minmax(0,1.5fr)_minmax(0,1.3fr)_108px_124px_108px_20px] md:items-center md:gap-x-6";

function Row({ r, rank }: { r: BoardRow; rank: number }) {
  const name = r.symbol ?? r.name ?? shortAddress(r.token);
  const unlock = r.nearest === null ? "Never" : <TimeLeft until={Number(r.nearest)} />;
  const date = r.nearest === null ? "Locked for good" : fmtDate(isoOf(r.nearest));
  return (
    <li className={`relative px-4 py-3 transition-colors hover:bg-raised md:min-h-[72px] md:px-6 ${COLS}`}>
      <span className="hidden text-sm font-semibold text-ink-3 md:block" aria-hidden="true">
        {rank}
      </span>
      <div className="flex min-w-0 items-center gap-3">
        <TokenIcon address={r.token} symbol={r.symbol} size={44} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base leading-5 font-bold">
            <Link href={`/t/${r.token}`} prefetch={false} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-control focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ice">
              {name}
            </Link>
          </h3>
          <div className="mt-1.5 flex items-center gap-2">
            {r.quantum > 0 && <KeyChip quantum />}
            {r.lockers.includes("PinkLock") && <KeyChip quantum={false} />}
            <span className="hidden truncate font-mono text-xs text-ink-3 lg:inline">{shortAddress(r.token)}</span>
          </div>
        </div>
        {/* phone: share and countdown sit opposite the name */}
        <div className="text-right leading-5 md:hidden">
          <p className="text-base font-bold">{fmtPercent(r.percent)}</p>
          <p className="mt-1.5 text-[13px] text-ink-2">{unlock}</p>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3 md:mt-0">
        <SupplyBar quantum={r.quantum} wallet={r.percent - r.quantum} />
        <span className="hidden w-14 shrink-0 text-right font-bold md:block">{fmtPercent(r.percent)}</span>
        <span className="shrink-0 text-[13px] text-ink-2 md:hidden">{r.value === null ? "No price" : `${fmtUsd(r.value)} locked`}</span>
      </div>
      <p className="hidden text-right font-bold md:block">{fmtUsd(r.value)}</p>
      <div className="hidden text-right leading-5 md:block">
        <p className="font-semibold">{unlock}</p>
        <p className="text-[13px] text-ink-2">{date}</p>
      </div>
      <div className="hidden text-right leading-5 md:block">
        <p className="font-semibold">{fmtUsd(r.liquidity)}</p>
        {r.change24h !== null && <p className={`text-[13px] ${r.change24h > 0 ? "text-up" : r.change24h < 0 ? "text-down" : "text-ink-2"}`}>{fmtChange(r.change24h)}</p>}
      </div>
      <CaretRight size={16} className="hidden text-ink-3 md:block" aria-hidden="true" />
    </li>
  );
}

export function BoardTable({ rows }: { rows: BoardRow[] }) {
  const [sort, setSort] = useState<Sort>("liquidity");
  const [filter, setFilter] = useState<Filter>("all");
  const shown = rows.filter((r) => (filter === "all" ? true : filter === "quantum" ? r.quantum > 0 : r.lockers.includes("PinkLock"))).sort(by[sort]);
  const head = (id: Sort, label: string, align = "justify-end") => (
    <button type="button" aria-pressed={sort === id} onClick={() => setSort(id)} className={`flex min-h-11 w-full cursor-pointer items-center gap-1 whitespace-nowrap hover:text-ink ${align} ${sort === id ? "text-ink" : ""}`}>
      {sort === id && <ArrowDown size={13} weight="bold" aria-hidden="true" className={id === "nearest" ? "rotate-180" : ""} />}
      {label}
    </button>
  );
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="seg max-w-full overflow-x-auto" role="group" aria-label="What opens the lock">
          {(
            [
              ["all", "All"],
              ["quantum", "Quantum-Locked"],
              ["wallet", "Wallet key"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-2 md:hidden">
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="min-h-11 rounded-control border border-line bg-raised px-3 text-base font-semibold text-ink">
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.short}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shown.length ? (
        <div className="panel overflow-hidden">
          <div className={`hidden bg-raised px-4 text-[13px] font-semibold text-ink-2 ${COLS}`}>
            <span aria-hidden="true">#</span>
            <span>Token</span>
            {head("percent", "Share of supply locked", "justify-start")}
            {head("value", "Value locked")}
            {head("nearest", "Unlocks in")}
            {head("liquidity", "Liquidity, 24h")}
            <span />
          </div>
          <ol className="divide-y divide-line">
            {shown.map((r, i) => (
              <Row key={r.token} r={r} rank={i + 1} />
            ))}
          </ol>
        </div>
      ) : (
        <div className="panel flex flex-col items-start gap-4 p-6 md:flex-row md:items-center md:justify-between md:p-8">
          <div>
            <p className="text-xl font-bold">{filter === "quantum" ? "Rank 1 is open" : "No locks to rank"}</p>
            <p className="mt-1 max-w-xl text-ink-2">
              {filter === "quantum" ? "Lock 1% or more of your supply with a post-quantum key for 7 days or longer and your coin leads this list." : "A token lands here when 1% or more of its supply is locked for 7 days or longer."}
            </p>
          </div>
          <Link href="/lock" className="btn btn-primary">
            Lock your supply
          </Link>
        </div>
      )}
    </>
  );
}
