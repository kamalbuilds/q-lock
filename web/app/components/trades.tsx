"use client";

import { ArrowSquareOut } from "@phosphor-icons/react";
import { useState } from "react";
import type { Trade } from "@/lib/market";
import { explorerUrl, shortAddress, txUrl } from "./address";
import { useNow } from "./countdown";
import { compactNumber, fmtAge, fmtPrice, fmtUsd } from "./format";
import { usePoll } from "./use-poll";

const COLS = "grid grid-cols-[48px_48px_minmax(0,1fr)_minmax(0,1fr)_32px] items-center gap-x-3 md:grid-cols-[64px_64px_repeat(4,minmax(0,1fr))_32px]";

const FIRST = 20;

/** The latest trades in the token's deepest pool. */
export function Trades({ address, symbol }: { address: string; symbol: string }) {
  const data = usePoll<{ trades: Trade[] | null }>(`/api/trades/${address}`);
  const now = useNow();
  const [all, setAll] = useState(false);
  if (data === undefined) return <div role="status" aria-label="Loading trades" className="gut grid gap-2 py-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-8" />)}</div>;
  if (!data?.trades?.length) return <p className="gut py-12 text-center text-ink-2">{data?.trades ? `Nobody has traded ${symbol} lately.` : "The trade source did not answer. It is tried again every 30 seconds."}</p>;
  return (
    <>
      <div role="table" aria-label={`Latest ${symbol} trades`}>
        <div role="row" className={`gut h-10 border-b border-line text-xs text-ink-3 ${COLS}`}>
          <span role="columnheader">Age</span>
          <span role="columnheader">Type</span>
          <span role="columnheader" className="text-right">Total</span>
          <span role="columnheader" className="text-right">Amount</span>
          <span role="columnheader" className="text-right max-md:hidden">Price</span>
          <span role="columnheader" className="text-right max-md:hidden">Trader</span>
          <span role="columnheader" className="sr-only">Transaction</span>
        </div>
        {data.trades.slice(0, all ? undefined : FIRST).map((t, i) => (
          <div role="row" key={`${t.tx}${i}`} className={`gut h-11 border-b border-line hover:bg-panel md:h-10 ${COLS}`}>
            <span role="cell" className="text-ink-3">{now ? fmtAge(now - t.at) : ""}</span>
            <span role="cell" className={t.buy ? "text-up" : "text-down"}>{t.buy ? "Buy" : "Sell"}</span>
            <span role="cell" className={`text-right ${t.buy ? "text-up" : "text-down"}`}>{fmtUsd(t.usd)}</span>
            <span role="cell" className="truncate text-right">{compactNumber(t.amount)}</span>
            <span role="cell" className="text-right max-md:hidden">{fmtPrice(t.price)}</span>
            <span role="cell" className="text-right max-md:hidden">
              <a className="font-mono text-xs text-ink-2 hover:text-ink" href={explorerUrl(t.wallet)} target="_blank" rel="noopener noreferrer">{shortAddress(t.wallet)}</a>
            </span>
            <span role="cell" className="text-right">
              <a className="icon-btn" href={txUrl(t.tx)} target="_blank" rel="noopener noreferrer" aria-label="Open the transaction in a new tab"><ArrowSquareOut size={14} aria-hidden="true" /></a>
            </span>
          </div>
        ))}
      </div>
      {!all && data.trades.length > FIRST && (
        <div className="gut py-3 text-center">
          <button type="button" className="btn btn-secondary" onClick={() => setAll(true)}>Show all {data.trades.length} trades</button>
        </div>
      )}
    </>
  );
}
