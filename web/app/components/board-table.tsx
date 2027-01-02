"use client";

import { CaretDown, CaretUp, CaretUpDown, Key, LockSimpleOpen, ShieldCheck } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { okxBuyUrl, shortAddress } from "./address";
import { arrange, dirOf, FIRST, inTab, tradesOf, type SortKey, type Tab } from "./arrange";
import { CopyButton } from "./copy";
import { TimeLeft } from "./countdown";
import { fmtAge, fmtChange, fmtDate, fmtPercent, fmtPrice, fmtUsd, NONE, toneOf } from "./format";
import { isoOf, MIN_DAYS, MIN_PERCENT } from "./proof";
import { SupplyBar } from "./supply-bar";
import { TokenIcon } from "./token-icon";
import type { BoardRow } from "./vault-data";

const TABS: { id: Tab; label: string }[] = [
  { id: "hot", label: "Trending" },
  { id: "locked", label: "Locked" },
  { id: "soon", label: "Unlocking soon" },
  { id: "quantum", label: "Quantum-Locked" },
];
const EMPTY: Record<Tab, { title: string; text: string }> = {
  hot: { title: "Trending coins are not loading", text: "The market source did not answer. The Locked tab still works." },
  locked: { title: "No locks to rank", text: `A coin lands here when ${MIN_PERCENT}% or more of its supply is locked for ${MIN_DAYS} days or longer.` },
  soon: { title: "Nothing opens in the next 30 days", text: "Coins whose first unlock is less than a month away show up here." },
  quantum: { title: "Rank 1 is open", text: `Lock ${MIN_PERCENT}% or more of your supply with a post-quantum key and your coin leads this list.` },
};

// phone: token, locked, market cap. Each wider screen adds columns and never scrolls sideways.
const COLS = "grid grid-cols-[minmax(0,1fr)_92px_92px] items-center gap-x-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_88px_96px_96px_72px] md:gap-x-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_88px_104px_96px_88px_88px_72px] xl:gap-x-6";
const TRADES = "xl:grid-cols-[24px_minmax(0,1.3fr)_minmax(0,1.1fr)_96px_112px_96px_96px_96px_80px_88px]";
const NO_TRADES = "xl:grid-cols-[24px_minmax(0,1.3fr)_minmax(0,1.1fr)_96px_112px_96px_96px_96px_88px]";

const Change = ({ n }: { n: number | null }) => <p className={`text-xs leading-4 ${toneOf(n)}`}>{fmtChange(n)}</p>;

function Cap({ r }: { r: BoardRow }) {
  const m = r.market;
  const fdv = m?.marketCapUsd == null && m?.fdvUsd != null;
  return (
    <p className="text-warn">
      {fmtUsd(m?.marketCapUsd ?? m?.fdvUsd ?? null)}
      {fdv && <span className="ml-1 text-xs text-ink-3">FDV</span>}
    </p>
  );
}

function Locked({ r }: { r: BoardRow }) {
  if (r.unread) return <span className="text-ink-3">Not read</span>;
  const bar = (
    <span className="hidden min-w-0 flex-1 md:block">
      <SupplyBar quantum={r.quantum} wallet={r.percent - r.quantum} />
    </span>
  );
  if (r.percent < MIN_PERCENT)
    return (
      <span className="flex items-center justify-end gap-3 md:justify-start">
        {bar}
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-down md:w-24">
          <LockSimpleOpen size={14} aria-hidden="true" /> {r.percent > 0 ? `Under ${MIN_PERCENT}%` : "None found"}
        </span>
      </span>
    );
  const Icon = r.quantum * 2 >= r.percent ? ShieldCheck : Key;
  return (
    <span className="flex items-center justify-end gap-3 md:justify-start">
      {bar}
      <span className="inline-flex shrink-0 items-center gap-1 font-semibold md:w-24">
        <Icon size={14} weight="fill" className={Icon === Key ? "text-steel" : "text-ice"} aria-hidden="true" />
        <span className="sr-only">{Icon === Key ? "wallet key, " : "post-quantum key, "}</span>
        {fmtPercent(r.percent)}
      </span>
    </span>
  );
}

const Opens = ({ r }: { r: BoardRow }) => (r.percent < MIN_PERCENT ? <span className="text-ink-3">{NONE}</span> : r.nearest === null ? <>Never</> : <TimeLeft until={Number(r.nearest)} />);

function Row({ r, rank, readAt, trades }: { r: BoardRow; rank: number; readAt: number; trades: boolean }) {
  const name = r.symbol ?? r.name ?? shortAddress(r.token);
  return (
    <div role="row" className={`gut relative min-h-16 border-b border-line transition-colors hover:bg-panel ${COLS} ${trades ? TRADES : NO_TRADES}`}>
      <span className="hidden text-xs text-ink-3 xl:block" aria-hidden="true">
        {rank}
      </span>
      <div role="cell" className="flex min-w-0 items-center gap-3">
        <TokenIcon address={r.token} symbol={r.symbol} size={36} className="max-[340px]:hidden" />
        <div className="min-w-0">
          <h2 className="flex min-w-0 items-baseline gap-2 text-base leading-5 font-semibold">
            <Link href={`/t/${r.token}`} prefetch={false} className="truncate after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ice">
              {name}
            </Link>
            {r.name && r.name !== name && <span className="truncate text-xs font-normal text-ink-3 max-lg:hidden">{r.name}</span>}
          </h2>
          <p className="mt-1 flex items-center gap-2 text-xs leading-4 text-ink-3">
            {r.market?.openedAt != null && <span title="Since its first known pool opened">{fmtAge(readAt - r.market.openedAt)}</span>}
            <span className="font-mono max-[390px]:hidden sm:hidden">{r.token.slice(0, 6)}</span>
            <span className="font-mono max-sm:hidden">{shortAddress(r.token)}</span>
            <span className="relative z-1 -my-1 inline-flex">
              <CopyButton text={r.token} what="Address" />
            </span>
          </p>
        </div>
      </div>
      <div role="cell" className="text-right md:text-left">
        <Locked r={r} />
        {r.percent >= MIN_PERCENT && (
          <p className="text-xs leading-4 text-ink-3 md:hidden">
            <Opens r={r} />
          </p>
        )}
      </div>
      <div role="cell" className="hidden text-right md:block">
        <p>
          <Opens r={r} />
        </p>
        {r.nearest !== null && r.percent >= MIN_PERCENT && <p className="text-xs leading-4 text-ink-3">{fmtDate(isoOf(r.nearest))}</p>}
      </div>
      <div role="cell" className="hidden text-right md:block">
        <p>{fmtPrice(r.market?.priceUsd ?? null)}</p>
        <Change n={r.market?.change24h ?? null} />
      </div>
      <div role="cell" className="text-right">
        <Cap r={r} />
        <span className="md:hidden">
          <Change n={r.market?.change24h ?? null} />
        </span>
      </div>
      <p role="cell" className="hidden text-right lg:block">{fmtUsd(r.market?.liquidityUsd ?? null)}</p>
      <p role="cell" className="hidden text-right lg:block">{fmtUsd(r.market?.volume24hUsd ?? null)}</p>
      <div role="cell" className={`hidden text-right ${trades ? "xl:block" : ""}`}>
        <p>{tradesOf(r.market)?.toLocaleString("en-US") ?? NONE}</p>
        {tradesOf(r.market) !== null && (
          <p className="text-xs leading-4">
            <span className="text-up">{r.market!.buys24h}</span>
            <span className="text-ink-3">/</span>
            <span className="text-down">{r.market!.sells24h}</span>
          </p>
        )}
      </div>
      <div role="cell" className="hidden md:block">
        <a className="btn btn-buy relative z-1 w-full !min-h-8 !px-3" href={okxBuyUrl(r.token)} target="_blank" rel="noopener noreferrer" aria-label={`Buy ${name} on OKX DEX, opens in a new tab`}>
          Buy
        </a>
      </div>
    </div>
  );
}

export function BoardTable({ rows, hot, readAt }: { rows: BoardRow[]; hot: BoardRow[]; readAt: number }) {
  const [tab, setTab] = useState<Tab>(hot.length ? "hot" : "locked");
  const [sort, setSort] = useState<{ key: SortKey; up: boolean } | null>(null);
  const lists = Object.fromEntries(TABS.map((t) => [t.id, inTab(t.id, rows, hot, readAt)])) as Record<Tab, BoardRow[]>;
  const shown = sort ? arrange(lists[tab], sort.key, sort.up) : lists[tab];
  // the trades column has one source, and a column of dashes helps nobody
  const trades = shown.some((r) => tradesOf(r.market) !== null);
  const sources = [...new Set(shown.flatMap((r) => (r.market ? [r.market.source] : [])))].join(" and ");
  const scope = `Locks: Q-Lock and PinkLock${sources && `. Prices: ${sources}`}`;
  const by = sort ?? FIRST[tab];
  const head = (key: SortKey, label: string, cls = "") => {
    const on = by.key === key;
    return (
      <div role="columnheader" aria-sort={on ? (by.up ? "ascending" : "descending") : "none"} className={cls}>
        <button type="button" onClick={() => setSort(on ? { key, up: !by.up } : { key, up: dirOf(key) })} className={`inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-end gap-1 md:min-h-10 whitespace-nowrap hover:text-ink ${on ? "text-ink" : ""}`}>
          {label}
          {on ? by.up ? <CaretUp size={10} weight="fill" aria-hidden="true" /> : <CaretDown size={10} weight="fill" aria-hidden="true" /> : <CaretUpDown size={10} weight="bold" className="max-md:hidden" aria-hidden="true" />}
        </button>
      </div>
    );
  };
  return (
    <>
      <div className="gut flex items-center justify-between gap-4 border-b border-line">
        <div className="tabs" role="group" aria-label="Lists">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setSort(null);
              }}
              className="!text-base"
            >
              {t.label}
              {t.id !== "hot" && <span className="ml-1 text-xs font-medium text-ink-3">{lists[t.id].length}</span>}
            </button>
          ))}
        </div>
        <p className="shrink-0 text-xs text-ink-3 max-lg:hidden">{scope}</p>
      </div>
      {shown.length ? (
        <div role="table" aria-label={TABS.find((t) => t.id === tab)!.label}>
          <div role="row" className={`gut sticky top-14 z-10 h-11 md:h-10 border-b border-line bg-panel text-xs text-ink-3 ${COLS} ${trades ? TRADES : NO_TRADES}`}>
            <span className="hidden xl:block" aria-hidden="true">
              #
            </span>
            {head("age", "Token / Age")}
            {head("percent", "Supply locked", "text-right md:text-left")}
            {head("nearest", "Unlocks in", "hidden text-right md:block")}
            {head("change", "Price / 24h", "hidden text-right md:block")}
            {head("cap", "MCap", "text-right")}
            {head("liquidity", "Liquidity", "hidden text-right lg:block")}
            {head("volume", "24h volume", "hidden text-right lg:block")}
            {trades && head("trades", "24h trades", "hidden text-right xl:block")}
            <span role="columnheader" className="hidden md:block">
              <span className="sr-only">Buy</span>
            </span>
          </div>
          <div role="rowgroup">
            {shown.map((r, i) => (
              <Row key={r.token} r={r} rank={i + 1} readAt={readAt} trades={trades} />
            ))}
          </div>
        </div>
      ) : (
        <div className="gut flex min-h-80 flex-col items-center justify-center border-b border-line py-12 text-center">
          <p className="text-base font-semibold">{EMPTY[tab].title}</p>
          <p className="mt-1 max-w-sm text-ink-2">{EMPTY[tab].text}</p>
          {tab !== "hot" && (
            <Link href="/lock" className="btn btn-tint mt-4">
              Lock your supply
            </Link>
          )}
        </div>
      )}
      {shown.length > 0 && <p className="gut border-b border-line py-3 text-xs text-ink-3 lg:hidden">{scope}</p>}
    </>
  );
}
