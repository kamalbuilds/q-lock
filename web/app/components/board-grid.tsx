"use client";

import { Key, Plus, ShieldCheck, Warning, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { shortAddress } from "./address";
import { groups, REAL_POOL, type Order } from "./arrange";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtPercent, fmtUsd, NONE } from "./format";
import { isoOf, lockingWallets, MIN_DAYS, MIN_PERCENT, NOT_READ } from "./proof";
import { SupplyBar } from "./supply-bar";
import { LockedToken } from "./token-icon";
import type { BoardRow, Busy } from "./vault-data";
import { VaultNote, vaultOpen } from "./vault-note";

const ORDERS: { id: Order; label: string }[] = [
  { id: "share", label: "Most locked" },
  { id: "longest", label: "Longest" },
  { id: "soonest", label: "Opens soonest" },
];

/** One line of the list, whatever group it is in: the same facts for every coin. */
type Line = {
  token: string;
  name: string;
  kind: "quantum" | "wallet" | "none";
  /** percent of supply locked */
  locked: number;
  /** percent of supply that wallet holds outside any lock, null when it was not read */
  free: number | null;
  /** the wallet it was read from, the only one */
  who: string;
  /** when the locked part first opens, null when never, undefined when nothing is locked */
  opens: bigint | null | undefined;
  /** dollars locked, null when nobody quotes a price, undefined when nothing is locked */
  value: number | null | undefined;
  volume: number | null;
  /** the rest of what is locked, behind another kind of key */
  also: string | null;
};

const LAUNCH = "launch wallet";
/** A wallet that was read and has nothing: the one case where the number alone could pass for "safe". */
const empty = (l: Line) => l.free !== null && l.free < 0.01;

const ofRow = (r: BoardRow, quantum: boolean): Line => ({
  token: r.token,
  name: r.symbol ?? r.name ?? shortAddress(r.token),
  kind: quantum ? "quantum" : "wallet",
  locked: quantum ? r.quantum : r.percent,
  free: r.held?.percent ?? null,
  who: lockingWallets(r.held?.wallets ?? 1),
  opens: quantum ? r.quantumNearest : r.nearest,
  value: r.value === null ? null : quantum ? (r.value * r.quantum) / r.percent : r.value,
  volume: r.market?.volumeUsd ?? null,
  also: quantum && r.percent > r.quantum ? `${fmtPercent(r.percent - r.quantum)} more on PinkLock` : null,
});
const ofBusy = (c: Busy): Line => ({ token: c.token, name: c.symbol, kind: "none", locked: 0, free: c.dev?.percent ?? null, who: LAUNCH, opens: undefined, value: undefined, volume: c.volumeUsd, also: null });

const COLS = "md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_112px_104px_96px_96px] md:items-center md:gap-x-5";

const Free = ({ l }: { l: Line }) => (
  <>
    {l.free === null ? <span className="text-ink-3">Not read</span> : <span className={empty(l) ? "text-ink-2" : "font-semibold text-down"}>{empty(l) ? "0%" : fmtPercent(l.free)}</span>}
    <span className="block text-xs leading-4 whitespace-nowrap text-ink-3 max-md:hidden">
      {l.who}
      {empty(l) && <span className="block">others not checked</span>}
    </span>
  </>
);
const Opens = ({ at }: { at: Line["opens"] }) =>
  at === undefined ? (
    <span className="text-ink-3">{NONE}</span>
  ) : at === null ? (
    <>Never</>
  ) : (
    <>
      <span className="whitespace-nowrap">{fmtDate(isoOf(at))}</span>
      <span className="block text-xs leading-4 whitespace-nowrap text-ink-3">
        <TimeLeft until={Number(at)} />
      </span>
    </>
  );
const Dollars = ({ n, none = NONE }: { n: number | null | undefined; none?: string }) => (n === undefined ? <span className="text-ink-3">{NONE}</span> : n === null ? <span className="text-ink-3">{none}</span> : n === 0 ? <span className="text-ink-3">$0</span> : <>{fmtUsd(n)}</>);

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
  const tone = l.kind === "quantum" ? "text-ice" : l.kind === "none" ? "text-down" : "";
  return (
    <div role="row" className={`relative border-b border-line px-4 py-3 transition-colors hover:bg-raised md:min-h-15 md:py-1.5 ${l.kind === "quantum" ? "bg-ice-panel" : "bg-panel"} ${COLS}`}>
      <div role="cell" className="flex min-w-0 items-center gap-3">
        <LockedToken address={l.token} symbol={l.name} kind={l.kind} state={l.kind === "none" ? "not_locked" : "locked"} size={28} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base leading-5 font-semibold">
            <Link href={`/t/${l.token}`} prefetch={false} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ice">
              {l.name}
            </Link>
          </h3>
          <p className="flex items-center gap-1.5 text-xs leading-4 text-ink-3">
            {l.kind !== "none" && (
              <span className={`inline-flex items-center gap-1 whitespace-nowrap ${l.kind === "quantum" ? "text-ice" : "text-steel"}`}>
                {l.kind === "quantum" ? <ShieldCheck size={12} weight="fill" aria-hidden="true" /> : <Key size={12} weight="fill" aria-hidden="true" />}
                {l.kind === "quantum" ? "Q-Lock" : "PinkLock"}
              </span>
            )}
            <span className="truncate font-mono">{shortAddress(l.token)}</span>
            {twin && (
              <span className="inline-flex shrink-0 items-center gap-1 text-warn" title="Another coin in this list uses the same ticker">
                <Warning size={12} weight="fill" aria-hidden="true" /> <span className="max-lg:sr-only">Shared ticker</span>
              </span>
            )}
          </p>
        </div>
        <p className={`shrink-0 text-right font-bold md:hidden ${l.kind === "none" ? "text-base leading-6" : "text-xl leading-6"} ${tone}`}>{l.kind === "none" ? "No supply lock found" : fmtPercent(l.locked)}</p>
      </div>
      <div role="cell" className="max-md:hidden">
        <p className={`text-base leading-5 font-semibold ${tone}`}>{l.kind === "none" ? "No supply lock found" : fmtPercent(l.locked)}</p>
        <span className="mt-1 block max-w-56">
          <SupplyBar quantum={l.kind === "quantum" ? l.locked : 0} wallet={l.kind === "wallet" ? l.locked : 0} held={l.free ?? 0} />
        </span>
        {l.also && <p className="mt-1 text-xs leading-4 text-ink-2">{l.also}</p>}
      </div>
      <div className="mt-2 grid grid-cols-[1.25fr_1.2fr_1.05fr_0.95fr] gap-x-2 md:contents">
        <Cell label={`${l.who[0].toUpperCase()}${l.who.slice(1)}`.replace(/^(\d+) locking/, "$1")} right>
          <Free l={l} />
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
      {(l.also || empty(l)) && <p className="mt-1 text-xs leading-4 text-ink-2 md:hidden">{[l.also && `${l.also}.`, empty(l) && "Other wallets are not checked."].filter(Boolean).join(" ")}</p>}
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

const HEADS = ["Coin", "Locked", "Wallet holds", "Opens", "Locked value", "24h volume"];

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
  <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-t-panel border-b border-line bg-ice-panel px-4 py-3">
    <LockedToken address={null} kind="quantum" state="not_locked" size={32} empty={<Plus size={16} weight="bold" className="text-ice" />} />
    <div className="min-w-0 flex-1 basis-52">
      <h2 className="text-lg leading-6 font-bold text-ice">{sure ? "First Q-Lock goes here" : "Your Q-Lock goes here"}</h2>
      <p className="text-sm leading-5 text-ink-2">A lock that no wallet opens, stolen or not. Only the dev&apos;s key file does.</p>
      <VaultNote className="mt-0.5" />
    </div>
    <Link href="/lock" className="btn btn-primary max-sm:w-full">
      {vaultOpen() ? "Lock my supply" : "Prepare a lock"}
    </Link>
  </div>
);

export function BoardGrid({ rows, busiest, failed }: { rows: BoardRow[]; busiest: Busy[]; /** a lock source did not answer */ failed: boolean }) {
  const [order, setOrder] = useState<Order>("share");
  const { quantum, wallet, thin } = groups(rows, order);
  const names = [...rows.map((r) => r.symbol ?? ""), ...busiest.filter((c) => !rows.some((r) => r.token === c.token)).map((c) => c.symbol)].map((s) => s.toLowerCase());
  const twin = (name: string) => names.filter((n) => n === name.toLowerCase()).length > 1;
  const row = (l: Line) => <Row key={l.token} l={l} twin={twin(l.name)} />;
  const open = busiest.filter((c) => !c.locked);
  const traded = open.reduce((a, c) => a + c.volumeUsd, 0);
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
          <Group id="q" title={<span className="text-ice">{`${quantum.length} ${quantum.length === 1 ? "coin" : "coins"} in Q-Lock`}</span>} text="No wallet opens these, stolen or not. Only the dev's key file does." side={<div><Link href="/lock" className="btn btn-primary">Lock my supply</Link><VaultNote className="mt-1" /></div>} />
          <Rows of="q">{quantum.map((r) => row(ofRow(r, true)))}</Rows>
        </div>
      )}
      {open.length > 0 && (
        <div>
          <Group
            id="busy"
            title={
              open.length === busiest.length ? (
                <>
                  <span className="text-down">None</span> of X Layer&apos;s {open.length} busiest coins has a supply lock we can find
                </>
              ) : (
                <>
                  <span className="text-down">{open.length}</span> of X Layer&apos;s {busiest.length} busiest coins {open.length === 1 ? "has" : "have"} no supply lock we can find
                </>
              )
            }
            text={`${fmtUsd(traded)} of ${open.length === 1 ? "it" : "them"} traded in 24 hours. We read the wallet that launched each coin and no others.`}
          />
          <Rows of="busy">{open.map((c) => row(ofBusy(c)))}</Rows>
        </div>
      )}
      {others > 0 && (
        <div>
          <Group
            id="pink"
            title={`${others} ${others === 1 ? "coin" : "coins"} locked on PinkLock`}
            text="A different locker. From the day one opens, anyone with the dev's wallet can take it."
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
            <>
              <p id="thin" className="border-b border-line bg-panel px-4 py-2 text-sm leading-5 text-ink-2">
                {thin.length} more with under {fmtUsd(REAL_POOL)} in their pools. Hard to sell, locked or not.
              </p>
              <Rows of="thin">{thin.map((r) => row(ofRow(r, false)))}</Rows>
            </>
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
      <p className="max-w-[65ch] bg-ground px-4 pt-3 text-sm leading-5 text-ink-3">
        Your coin is not listed? Type it in the field above. The list holds every coin with {MIN_PERCENT}% or more of supply locked for {MIN_DAYS} days or longer in Q-Lock or PinkLock{busiest.length > 0 && `, and the ${busiest.length} most traded coins`}. {NOT_READ} &quot;Wallet holds&quot; is what the wallet behind the lock has outside it, or the wallet that launched the coin when there is no lock. A dev can hold more in other wallets, and those are not checked.
      </p>
    </section>
  );
}
