"use client";

import { Key, Plus, ShieldCheck, Warning, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { shortAddress } from "./address";
import { groups, REAL_POOL, slotTitle, type Order } from "./arrange";
import { TimeLeft } from "./countdown";
import { fmtDate, fmtPercent, fmtUsd, fmtUsdShort, NONE } from "./format";
import { isLoose, isoOf, kindOf, MIN_DAYS, MIN_PERCENT } from "./proof";
import { SupplyBar } from "./supply-bar";
import { LockedToken, type Parts } from "./token-icon";
import type { BoardRow, Busy } from "./vault-data";
import { LOCKERS, vaultOpen } from "./vault-note";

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
  /** only a first part opens then */
  first: boolean;
  /** dollars locked, null when nobody quotes a price */
  value: number | null;
  volume: number | null;
  /** the rest of what is locked, behind another kind of key */
  also: string | null;
  /** everything known of the supply: the bar and the padlock draw the same three parts */
  parts: Parts;
  /** the Q-Locks here were made by another wallet than the one that launched the coin */
  stranger: boolean;
};

const ofRow = (r: BoardRow, quantum: boolean): Line => ({
  token: r.token,
  name: r.symbol ?? r.name ?? shortAddress(r.token),
  quantum,
  locked: quantum ? r.quantum : r.percent,
  free: r.held?.percent ?? null,
  wallets: r.held?.wallets ?? 1,
  opens: quantum ? r.quantumNearest : r.nearest,
  first: quantum ? r.quantumParts : r.parts,
  value: r.value === null ? null : quantum ? (r.value * r.quantum) / r.percent : r.value,
  volume: r.market?.volumeUsd ?? null,
  also: quantum && r.percent > r.quantum ? `${fmtPercent(r.percent - r.quantum)} more on PinkLock` : null,
  parts: { quantum: r.quantum, wallet: r.percent - r.quantum, free: r.held?.percent ?? null },
  stranger: quantum && r.byLaunch === false,
});

const COLS = "md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_128px_104px_96px_96px] md:items-center md:gap-x-5";

/** A share held in a wallet that was read. Red from the size that can move a price. */
const Share = ({ n }: { n: number | null }) => (n === null ? <span className="text-ink-3">Not read</span> : <span className={isLoose(n) ? "font-semibold text-down" : "text-ink-2"}>{n >= 0.01 ? fmtPercent(n) : "0%"}</span>);
const Opens = ({ at, first }: { at: Line["opens"]; first: boolean }) =>
  at === null ? (
    <>Never</>
  ) : (
    <>
      <span className="whitespace-nowrap">{fmtDate(isoOf(at))}</span>
      <span className="block text-xs leading-4 whitespace-nowrap text-ink-3">
        <TimeLeft until={Number(at)} />
        {first && ", in parts"}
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
  const { quantum, wallet, free } = l.parts;
  const tone = l.quantum ? "text-ice" : "";
  return (
    <div role="row" className={`relative border-b border-line px-4 py-3 transition-colors hover:bg-raised md:min-h-15 md:py-1.5 ${l.quantum ? "bg-ice-panel" : "bg-panel"} ${COLS}`}>
      <div role="cell" className="flex min-w-0 items-center gap-3">
        <LockedToken address={l.token} symbol={l.name} kind={kindOf(quantum + wallet, quantum)} state="locked" size={28} parts={l.parts} />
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
          {l.stranger && <p className="text-xs leading-4 text-warn">{l.also ? "The Q-Lock share was not locked by the launch wallet" : "Not locked by the launch wallet"}</p>}
        </div>
        <p className={`shrink-0 text-right text-xl leading-6 font-bold md:hidden ${tone}`}>{fmtPercent(l.locked)}</p>
      </div>
      <div role="cell" className="max-md:hidden">
        <p className={`text-base leading-5 font-semibold ${tone}`}>{fmtPercent(l.locked)}</p>
        <span className="mt-1 block max-w-56">
          <SupplyBar quantum={quantum} wallet={wallet} held={free ?? 0} />
        </span>
        {l.also && <p className="mt-1 text-xs leading-4 text-ink-2">{l.also}</p>}
      </div>
      <div className="mt-2 grid grid-cols-[1.25fr_1.2fr_1.05fr_0.95fr] gap-x-2 md:contents">
        <Cell label="Wallet holds" right>
          <Share n={l.free} />
          {l.wallets > 1 && <span className="block text-xs leading-4 whitespace-nowrap text-ink-3">{l.wallets} wallets</span>}
        </Cell>
        <Cell label="Opens" right>
          <Opens at={l.opens} first={l.first} />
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
  <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 bg-ground pb-3">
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

/** One group of the list: the column names stand right over its rows, and on a phone each fact carries its own. */
const Rows = ({ of, heads = true, children }: { of: string; heads?: boolean; children: ReactNode }) => (
  <div role="table" aria-labelledby={of} className="relative">
    <div role="row" className={heads ? `border-b border-line bg-panel px-4 text-xs text-ink-3 max-md:sr-only md:h-9 ${COLS}` : "sr-only"}>
      {HEADS.map((h, i) => (
        <span key={h} role="columnheader" className={i > 1 ? "text-right" : ""}>
          {h}
        </span>
      ))}
    </div>
    {children}
  </div>
);

/** The place for a Q-Lock while no coin has one that counts. One line on a phone, so the real locks come soon. */
const Slot = ({ made }: { made: bigint | null }) => (
  <div className="flex items-center gap-3 rounded-panel bg-ice-panel px-3 py-2 md:px-4 md:py-2.5">
    <LockedToken address={null} kind="quantum" state="not_locked" size={22} empty={<Plus size={12} weight="bold" className="text-ice" />} />
    <div className="min-w-0 flex-1 text-sm leading-5 md:flex md:items-baseline md:gap-3">
      <h2 className={`font-bold text-ice md:text-base ${vaultOpen() ? "" : "max-md:sr-only"}`}>{slotTitle(made)}</h2>
      <p className={`text-ink-2 ${vaultOpen() ? "max-md:sr-only" : ""}`}>{vaultOpen() ? "Opens only with your post-quantum key file." : "The vault is not open yet."}</p>
    </div>
    <Link href="/lock" className="btn btn-tint shrink-0">
      {vaultOpen() ? "Lock my supply" : "Prepare a lock"}
    </Link>
  </div>
);

/** A number that carries the page, and the words that finish its sentence. */
const BIG = "block text-[32px] leading-9 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11";
const SAYS = "block text-sm leading-5 font-semibold text-ink-2 md:text-base md:leading-6";
/** Coins shown on a phone before the rest is asked for. */
const ON_PHONE = 6;

/** The coins people trade now and how few of them are locked: what this site is about. */
export function Busiest({ coins }: { coins: Busy[] }) {
  const [all, setAll] = useState(false);
  if (!coins.length) return null;
  const held = coins.filter((c) => c.percent >= MIN_PERCENT).length;
  const pooled = coins.filter((c) => c.pooled).length;
  return (
    <section aria-labelledby="busy" className="mb-6">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 md:flex md:gap-x-16">
        <h2 id="busy">
          <span className={BIG}>
            {held} of {coins.length}
          </span>
          <span className={SAYS}>
            busiest coins on X Layer {held === 1 ? "has" : "have"} a supply lock on {LOCKERS}
          </span>
        </h2>
        <p>
          <span className={BIG}>{fmtUsdShort(coins.reduce((a, c) => a + c.volumeUsd, 0))}</span>
          <span className={SAYS}>traded in them in 24 hours</span>
        </p>
      </div>
      <p className="mt-2 text-sm leading-5 text-ink-3">
        Counted from {MIN_PERCENT}% of supply, locked {MIN_DAYS} days or longer.{pooled > 0 && ` ${pooled} ${pooled === 1 ? "has" : "have"} a locked pool.`} We read the wallet that launched each coin. Other wallets are not checked.
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-2 md:mt-4 md:grid-cols-5">
        {coins.map((c, i) => (
          <li key={c.token} className={`relative flex min-w-0 items-center gap-2 rounded-control bg-panel px-2 py-2 transition-colors hover:bg-raised md:gap-4 md:px-4 md:py-3 ${i >= ON_PHONE && !all ? "max-md:hidden" : ""}`}>
            <LockedToken address={c.token} symbol={c.symbol} kind={kindOf(c.percent, c.quantum)} state={c.percent >= MIN_PERCENT ? "locked" : "not_locked"} size={40} />
            <div className="min-w-0 flex-1 text-xs leading-4 text-ink-3">
              <h3 className="truncate text-sm leading-5 font-semibold text-ink md:text-base">
                <Link href={`/t/${c.token}`} prefetch={false} className="after:absolute after:inset-0 after:rounded-control focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ice">
                  {c.symbol}
                </Link>
              </h3>
              <p className="whitespace-nowrap">{fmtUsdShort(c.volumeUsd)} in 24h</p>
              <p className="whitespace-nowrap">
                {c.percent >= MIN_PERCENT ? <span className="text-ink-2">{fmtPercent(c.percent)} locked</span> : <>Launch wallet <Share n={c.dev?.percent ?? null} /></>}
              </p>
              {c.pooled && <p className="whitespace-nowrap text-steel">Pool locked</p>}
            </div>
          </li>
        ))}
      </ul>
      {coins.length > ON_PHONE && !all && (
        <button type="button" className="btn btn-secondary mt-2 w-full md:hidden" onClick={() => setAll(true)}>
          Show all {coins.length}
        </button>
      )}
    </section>
  );
}

/** Rows of the PinkLock table before the rest is asked for. */
const IN_VIEW = 5;

export function BoardGrid({ rows, failed, made }: { rows: BoardRow[]; /** a lock source did not answer */ failed: boolean; /** locks the vault has ever taken, null when it was not read */ made: bigint | null }) {
  const [order, setOrder] = useState<Order>("share");
  const [all, setAll] = useState(false);
  const { quantum, wallet, thin } = groups(rows, order);
  const names = rows.map((r) => (r.symbol ?? "").toLowerCase());
  const twin = (name: string) => names.filter((n) => n === name.toLowerCase()).length > 1;
  const row = (l: Line) => <Row key={l.token} l={l} twin={twin(l.name)} />;
  const others = wallet.length + thin.length;
  const shown = all ? wallet : wallet.slice(0, IN_VIEW);
  return (
    <div className="grid gap-6">
      {quantum.length === 0 && <Slot made={made} />}
      {quantum.length > 0 && (
        <section aria-labelledby="q">
          <Group id="q" title={<span className="text-ice">{`${quantum.length} ${quantum.length === 1 ? "coin" : "coins"} in Q-Lock`}</span>} text="No wallet opens these, stolen or not. Only the key file of whoever locked them does." side={<Link href="/lock" className="btn btn-tint">Lock my supply</Link>} />
          <div className="overflow-hidden rounded-panel">
            <Rows of="q">{quantum.map((r) => row(ofRow(r, true)))}</Rows>
          </div>
        </section>
      )}
      {others > 0 && (
        <section aria-labelledby="pink">
          <Group
            id="pink"
            title={`${others} ${others === 1 ? "coin" : "coins"} locked on PinkLock`}
            text="What opens on a date, anyone with the locking wallet can take. We read that wallet and no others."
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
          <div className="overflow-hidden rounded-panel bg-panel">
            {shown.length > 0 && <Rows of="pink">{shown.map((r) => row(ofRow(r, false)))}</Rows>}
            {all && thin.length > 0 && (
              <>
                <h3 id="thin" className="border-b border-line bg-ground px-4 pt-5 pb-3 text-sm font-semibold text-ink-2">
                  Under {fmtUsd(REAL_POOL)} in their pools, or no price
                </h3>
                <Rows of="thin" heads={!wallet.length}>{thin.map((r) => row(ofRow(r, false)))}</Rows>
              </>
            )}
            {!all && shown.length < others && (
              <button type="button" className="min-h-11 w-full cursor-pointer px-4 text-sm font-semibold text-ink-2 hover:bg-raised hover:text-ink" onClick={() => setAll(true)}>
                Show all {others}
              </button>
            )}
          </div>
        </section>
      )}
      {!rows.length && failed && (
        <div role="alert" className="flex flex-col items-center rounded-panel bg-panel px-6 py-14 text-center">
          <WarningCircle size={32} className="text-warn" aria-hidden="true" />
          <p className="mt-3 text-base font-semibold">X Layer did not answer</p>
          <p className="mt-1 max-w-sm text-ink-2">The locks could not be read, so nothing can be listed yet. Reload in a minute.</p>
        </div>
      )}
    </div>
  );
}
