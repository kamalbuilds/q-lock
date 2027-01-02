"use client";

import { Key, Plus, ShieldCheck, Warning, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { shortAddress } from "./address";
import { groups, REAL_POOL, type Order } from "./arrange";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtPercent, fmtUsd, NONE } from "./format";
import { isLoose, isoOf } from "./proof";
import { SupplyBar } from "./supply-bar";
import { LockedToken } from "./token-icon";
import type { BoardRow, Busy } from "./vault-data";
import { vaultOpen } from "./vault-note";

const ORDERS: { id: Order; label: string }[] = [
  { id: "share", label: "Most locked" },
  { id: "longest", label: "Longest" },
  { id: "soonest", label: "Opens soonest" },
];

/** One line of the list: the same facts for every lock. */
type Line = {
  token: string;
  name: string;
  quantum: boolean;
  /** percent of supply locked */
  locked: number;
  /** percent of supply the wallets behind the lock hold outside it, null when it was not read */
  free: number | null;
  wallets: number;
  /** when the locked part first opens, null when never */
  opens: bigint | null;
  /** dollars locked, null when nobody quotes a price */
  value: number | null;
  volume: number | null;
  /** the rest of what is locked, behind another kind of key */
  also: string | null;
};

const ofRow = (r: BoardRow, quantum: boolean): Line => ({
  token: r.token,
  name: r.symbol ?? r.name ?? shortAddress(r.token),
  quantum,
  locked: quantum ? r.quantum : r.percent,
  free: r.held?.percent ?? null,
  wallets: r.held?.wallets ?? 1,
  opens: quantum ? r.quantumNearest : r.nearest,
  value: r.value === null ? null : quantum ? (r.value * r.quantum) / r.percent : r.value,
  volume: r.market?.volumeUsd ?? null,
  also: quantum && r.percent > r.quantum ? `${fmtPercent(r.percent - r.quantum)} more on PinkLock` : null,
});

const COLS = "md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_128px_104px_96px_96px] md:items-center md:gap-x-5";

/** A share held in a wallet that was read. Red from the size that can move a price. */
const Share = ({ n }: { n: number | null }) => (n === null ? <span className="text-ink-3">Not read</span> : <span className={isLoose(n) ? "font-semibold text-down" : "text-ink-2"}>{n >= 0.01 ? fmtPercent(n) : "0%"}</span>);
const Opens = ({ at }: { at: Line["opens"] }) =>
  at === null ? (
    <>Never</>
  ) : (
    <>
      <span className="whitespace-nowrap">{fmtDate(isoOf(at))}</span>
      <span className="block text-xs leading-4 whitespace-nowrap text-ink-3">
        <TimeLeft until={Number(at)} />
      </span>
    </>
  );
const Dollars = ({ n, none = NONE }: { n: number | null; none?: string }) => (n === null ? <span className="text-ink-3">{none}</span> : n === 0 ? <span className="text-ink-3">$0</span> : <>{fmtUsd(n)}</>);

/** A label over a fact, on phones only: on a desktop the column has a head. */
const Cell = ({ label, right = false, children }: { label: string; right?: boolean; children: ReactNode }) => (
  <div role="cell" className={`min-w-0 text-sm leading-5 ${right ? "md:text-right" : ""}`}>
    <p className="text-xs leading-4 text-ink-3 md:hidden" aria-hidden="true">
      {label}
    </p>
    {children}
  </div>
);

function Row({ l, twin }: { l: Line; /** another coin here has the same ticker */ twin: boolean }) {
  const kind = l.quantum ? "quantum" : "wallet";
  const tone = l.quantum ? "text-ice" : "";
  return (
    <div role="row" className={`relative border-b border-line px-4 py-3 transition-colors hover:bg-raised md:min-h-15 md:py-1.5 ${l.quantum ? "bg-ice-panel" : "bg-panel"} ${COLS}`}>
      <div role="cell" className="flex min-w-0 items-center gap-3">
        <LockedToken address={l.token} symbol={l.name} kind={kind} state="locked" size={28} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base leading-5 font-semibold">
            <Link href={`/t/${l.token}`} prefetch={false} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ice">
              {l.name}
            </Link>
          </h3>
          <p className="flex items-center gap-1.5 text-xs leading-4 text-ink-3">
            <span className={`inline-flex items-center gap-1 whitespace-nowrap ${l.quantum ? "text-ice" : "text-steel"}`}>
              {l.quantum ? <ShieldCheck size={12} weight="fill" aria-hidden="true" /> : <Key size={12} weight="fill" aria-hidden="true" />}
              {l.quantum ? "Q-Lock" : "PinkLock"}
            </span>
            <span className="truncate font-mono">{shortAddress(l.token)}</span>
            {twin && (
              <span className="inline-flex shrink-0 items-center gap-1 text-warn" title="Another coin in this list uses the same ticker">
                <Warning size={12} weight="fill" aria-hidden="true" /> <span className="max-lg:sr-only">Shared ticker</span>
              </span>
            )}
          </p>
        </div>
        <p className={`shrink-0 text-right text-xl leading-6 font-bold md:hidden ${tone}`}>{fmtPercent(l.locked)}</p>
      </div>
      <div role="cell" className="max-md:hidden">
        <p className={`text-base leading-5 font-semibold ${tone}`}>{fmtPercent(l.locked)}</p>
        <span className="mt-1 block max-w-56">
          <SupplyBar quantum={l.quantum ? l.locked : 0} wallet={l.quantum ? 0 : l.locked} held={l.free ?? 0} />
        </span>
        {l.also && <p className="mt-1 text-xs leading-4 text-ink-2">{l.also}</p>}
      </div>
      <div className="mt-2 grid grid-cols-[1.25fr_1.2fr_1.05fr_0.95fr] gap-x-2 md:contents">
        <Cell label="Wallet holds" right>
          <Share n={l.free} />
          {l.wallets > 1 && <span className="block text-xs leading-4 whitespace-nowrap text-ink-3">{l.wallets} wallets</span>}
        </Cell>
        <Cell label="Opens" right>
          <Opens at={l.opens} />
        </Cell>
        <Cell label="Locked value" right>
          <Dollars n={l.value} none="No price" />
        </Cell>
        <Cell label="24h volume" right>
          <Dollars n={l.volume} />
        </Cell>
      </div>
      {l.also && <p className="mt-1 text-xs leading-4 text-ink-2 md:hidden">{l.also}</p>}
    </div>
  );
}

/** A group's own heading inside the list. */
const Group = ({ id, title, text, side }: { id: string; title: ReactNode; text?: ReactNode; side?: ReactNode }) => (
  <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-line bg-ground px-4 pt-5 pb-3 md:px-4">
    <div className="min-w-0">
      <h2 id={id} className="text-lg leading-6 font-bold">
        {title}
      </h2>
      {text && <p className="mt-0.5 max-w-2xl text-sm leading-5 text-ink-2">{text}</p>}
    </div>
    {side}
  </div>
);

const HEADS = ["Coin", "Locked", "Locking wallet holds", "Opens", "Locked value", "24h volume"];

/** One group of the list as a table of its own, named by the heading with this id. The column names over the list are for the eye, these for the ear. */
const Rows = ({ of, children }: { of: string; children: ReactNode }) => (
  <div role="table" aria-labelledby={of} className="relative">
    <div role="row" className="sr-only">
      {HEADS.map((h) => (
        <span key={h} role="columnheader">
          {h}
        </span>
      ))}
    </div>
    {children}
  </div>
);

/** The top of the list while no coin has a Q-Lock: the place is real, and it is empty. */
const FirstSlot = ({ sure }: { /** everything was read, so nobody can have been first */ sure: boolean }) => (
  <div className="flex items-center gap-3 rounded-t-panel border-b border-line bg-ice-panel px-4 py-2.5">
    <LockedToken address={null} kind="quantum" state="not_locked" size={28} empty={<Plus size={14} weight="bold" className="text-ice" />} />
    <div className="min-w-0 flex-1 text-sm leading-5">
      <h2 className="text-base leading-5 font-bold text-ice">{sure ? "First Q-Lock goes here" : "Your Q-Lock goes here"}</h2>
      <p className="text-ink-2">{vaultOpen() ? "Opens only with the dev's post-quantum key file." : "The vault is not open yet. Make your key file now."}</p>
    </div>
    <Link href="/lock" className="btn btn-tint shrink-0">
      {vaultOpen() ? "Lock my supply" : "Prepare a lock"}
    </Link>
  </div>
);

const LOCKERS = "PinkLock or Q-Lock";

/** The coins people trade now, in small cards: what the question is about, and not a list of the same answer ten times. */
export function Busiest({ coins }: { coins: Busy[] }) {
  const open = coins.filter((c) => !c.locked);
  if (!open.length) return null;
  const traded = open.reduce((a, c) => a + c.volumeUsd, 0);
  return (
    <section aria-labelledby="busy" className="mb-6">
      <h2 id="busy" className="text-lg leading-6 font-bold">
        {open.length === coins.length ? "None" : open.length} of X Layer&apos;s {coins.length} busiest coins {open.length === coins.length || open.length === 1 ? "has" : "have"} {open.length === coins.length ? "a" : "no"} supply lock on {LOCKERS}
      </h2>
      <p className="mt-0.5 text-sm leading-5 text-ink-2">
        {fmtUsd(traded)} traded in 24 hours. We read the wallet that launched each coin. Other wallets are not checked.
      </p>
      <ul className="-mx-4 mt-3 grid auto-cols-[188px] grid-flow-col grid-rows-2 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid-flow-row md:grid-cols-5 md:grid-rows-none md:overflow-visible md:px-0">
        {open.map((c) => (
          <li key={c.token} className="relative flex min-w-0 items-center gap-3 rounded-control bg-panel px-3 py-2 transition-colors hover:bg-raised">
            <LockedToken address={c.token} symbol={c.symbol} kind="none" state="not_locked" size={24} />
            <div className="min-w-0 flex-1 text-xs leading-4 text-ink-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="truncate text-sm leading-5 font-semibold text-ink">
                  <Link href={`/t/${c.token}`} prefetch={false} className="after:absolute after:inset-0 after:rounded-control focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ice">
                    {c.symbol}
                  </Link>
                </h3>
                <span>{fmtUsd(c.volumeUsd)}</span>
              </div>
              <p className="whitespace-nowrap">
                Launch wallet <Share n={c.dev?.percent ?? null} />
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BoardGrid({ rows, failed }: { rows: BoardRow[]; /** a lock source did not answer */ failed: boolean }) {
  const [order, setOrder] = useState<Order>("share");
  const { quantum, wallet, thin } = groups(rows, order);
  const names = rows.map((r) => (r.symbol ?? "").toLowerCase());
  const twin = (name: string) => names.filter((n) => n === name.toLowerCase()).length > 1;
  const row = (l: Line) => <Row key={l.token} l={l} twin={twin(l.name)} />;
  const others = wallet.length + thin.length;
  return (
    <section aria-label="Locks on X Layer" className="overflow-hidden rounded-panel">
      {quantum.length === 0 && <FirstSlot sure={!failed} />}
      <div aria-hidden="true" className={`hidden h-9 border-b border-line bg-panel px-4 text-xs text-ink-3 ${COLS}`}>
        {HEADS.map((h, i) => (
          <span key={h} className={i > 1 ? "text-right" : ""}>
            {h}
          </span>
        ))}
      </div>
      {quantum.length > 0 && (
        <div>
          <Group id="q" title={<span className="text-ice">{`${quantum.length} ${quantum.length === 1 ? "coin" : "coins"} in Q-Lock`}</span>} text="No wallet opens these, stolen or not. Only the dev's key file does." side={<Link href="/lock" className="btn btn-tint">Lock my supply</Link>} />
          <Rows of="q">{quantum.map((r) => row(ofRow(r, true)))}</Rows>
        </div>
      )}
      {others > 0 && (
        <div>
          <Group
            id="pink"
            title={`${others} ${others === 1 ? "coin" : "coins"} locked on PinkLock`}
            text="From its date, anyone with the locking wallet can take it. We read that wallet and no others."
            side={
              <div className="seg max-w-full overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Order">
                {ORDERS.map((o) => (
                  <button key={o.id} type="button" aria-pressed={order === o.id} onClick={() => setOrder(o.id)}>
                    {o.label}
                  </button>
                ))}
              </div>
            }
          />
          {wallet.length > 0 && <Rows of="pink">{wallet.map((r) => row(ofRow(r, false)))}</Rows>}
          {thin.length > 0 && (
            <details className="group bg-panel">
              <summary id="thin" className="fold flex min-h-11 cursor-pointer items-center px-4 text-sm text-ink-2 hover:text-ink">
                <span className="group-open:hidden">Show {thin.length} more with under {fmtUsd(REAL_POOL)} in their pools</span>
                <span className="hidden group-open:inline">{thin.length} with under {fmtUsd(REAL_POOL)} in their pools: hard to sell, locked or not</span>
              </summary>
              <Rows of="thin">{thin.map((r) => row(ofRow(r, false)))}</Rows>
            </details>
          )}
        </div>
      )}
      {!rows.length && failed && (
        <div role="alert" className="flex flex-col items-center bg-panel px-6 py-14 text-center">
          <WarningCircle size={32} className="text-warn" aria-hidden="true" />
          <p className="mt-3 text-base font-semibold">X Layer did not answer</p>
          <p className="mt-1 max-w-sm text-ink-2">The locks could not be read, so nothing can be listed yet. Reload in a minute.</p>
        </div>
      )}
    </section>
  );
}
