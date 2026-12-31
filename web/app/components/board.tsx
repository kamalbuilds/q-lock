import { connection } from "next/server";
import { explorerUrl, shortAddress, txUrl } from "./address";
import { fmtDate, fmtLeft, fmtPercent } from "./format";
import { isoOf, MIN_DAYS, MIN_PERCENT, nowSec } from "./proof";
import { OPENS_SENTENCE, readBoard, type BoardRow, type PositionRow, type VaultRow } from "./vault-data";
import { LockerChip, VaultLine } from "./vault-line";

function Row({ r, rank, now }: { r: BoardRow; rank: number; now: bigint }) {
  const left = r.nearest === null ? null : Number(r.nearest - now);
  return (
    <li className="panel rounded-panel border border-line bg-panel p-4 md:grid md:grid-cols-[3rem_1fr_auto] md:items-center md:gap-x-6 md:p-5">
      <p className="num hidden text-[28px] text-ink-2 md:block" aria-hidden="true">
        {rank}
      </p>
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-4 md:block">
          <div className="min-w-0">
            <h3 className="font-display text-[28px] leading-none font-bold break-words">
              <span className="sr-only">Rank {rank}: </span>
              {r.symbol ?? r.name ?? shortAddress(r.token)}
            </h3>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
              {r.name && r.symbol && <span className="max-w-[14rem] truncate">{r.name}</span>}
              <a className="inline-flex min-h-11 items-center font-mono text-[13px] underline decoration-line-strong underline-offset-4 hover:text-ink" href={explorerUrl(r.token)} target="_blank" rel="noopener noreferrer" aria-label={`Contract ${r.token}, opens explorer`}>
                {shortAddress(r.token)}
              </a>
            </p>
          </div>
          <p className="num text-[40px] text-locked md:hidden">{fmtPercent(r.percent)}</p>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-raised" aria-hidden="true">
          <div className="h-full rounded-full bg-locked" style={{ width: `${Math.min(100, r.percent)}%` }} />
        </div>
        <p className="mt-3 text-sm leading-5">
          <LockerChip locker={r.locker} /> <span className="ml-1">{OPENS_SENTENCE[r.locker]}</span>
        </p>
        <p className="mt-1 text-sm leading-5 text-ink-2">
          {r.nearest === null ? "Never opens." : `First opens ${fmtDate(isoOf(r.nearest))}, in ${fmtLeft(left!)}.`}
          {r.locks > 1 && ` ${r.locks} locks.`}
          {r.vesting && " Some of it opens in steps."}
        </p>
      </div>
      <div className="mt-3 flex items-center justify-between gap-4 md:mt-0 md:flex-col md:items-end md:justify-center">
        <p className="num hidden text-[44px] text-locked md:block">{fmtPercent(r.percent)}</p>
        <a className="btn btn-secondary" href={`/t/${r.token}`}>
          See proof<span className="sr-only"> for {r.symbol ?? shortAddress(r.token)}</span>
        </a>
      </div>
    </li>
  );
}

function Position({ p, now }: { p: PositionRow; now: bigint }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 panel rounded-panel border border-line bg-panel px-4 py-3 text-sm">
      <p>
        <span className="font-semibold">{p.kind}</span> <span className="font-mono text-[13px] text-ink-2">#{p.tokenId.toString()}</span>
      </p>
      <p className="text-ink-2">
        {p.permanent ? "Never opens" : `Opens ${fmtDate(isoOf(p.unlockTime))}, in ${fmtLeft(Number(p.unlockTime - now))}`}
        {p.tx && (
          <>
            {" · "}
            <a className="inline-flex min-h-11 items-center font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={txUrl(p.tx)} target="_blank" rel="noopener noreferrer">
              Lock transaction<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </>
        )}
      </p>
    </li>
  );
}

function OwnLock({ r, now }: { r: VaultRow; now: bigint }) {
  const left = Number(r.unlockTime - now);
  return (
    <li className="panel rounded-panel border border-line bg-panel p-4 text-sm leading-5 md:flex md:items-center md:justify-between md:gap-6">
      <div className="min-w-0">
        <p className="font-display text-[28px] leading-none font-bold break-words">{r.what}</p>
        <p className="mt-3 flex flex-wrap items-center gap-2">
          <LockerChip locker="Q-Lock" />
          {r.permanent ? "Never opens" : OPENS_SENTENCE["Q-Lock"]}
          {r.ours && <span className="chip">Made by the Q-Lock team</span>}
        </p>
      </div>
      <div className="mt-3 md:mt-0 md:text-right">
        <p className="text-ink-2">
          Lock {r.id.toString()} · {r.released ? "Opened and paid out" : r.permanent ? "Locked for good" : left > 0 ? `Locked until ${fmtDate(isoOf(r.unlockTime))}, ${fmtLeft(left)} left` : `Date passed on ${fmtDate(isoOf(r.unlockTime))}, still in the vault`}
        </p>
        <p className="flex flex-wrap gap-x-5 md:justify-end">
          <a className="inline-flex min-h-11 items-center font-mono text-[13px] underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={txUrl(r.tx)} target="_blank" rel="noopener noreferrer">
            <span className="sr-only">Lock transaction </span>
            tx {r.tx.slice(0, 10)}…{r.tx.slice(-6)}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
          {!r.isNFT && (
            <a className="inline-flex min-h-11 items-center font-semibold underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={`/t/${r.token}`}>
              See proof<span className="sr-only"> for lock {r.id.toString()}</span>
            </a>
          )}
        </p>
      </div>
    </li>
  );
}

/** What our own vault holds. Nothing renders until there is a vault to read. */
export async function OwnVault() {
  await connection();
  const { vault } = await readBoard();
  if (!vault) return null;
  const now = nowSec();
  return (
    <section aria-labelledby="own" className="mt-14 md:mt-20">
      <h2 id="own" className="label">
        Locked in Q-Lock
      </h2>
      <p className="mt-2 text-base text-ink-2">
        <span className="num text-[28px] text-ink">{vault.total.toString()}</span> {vault.total === 1n ? "lock" : "locks"} made so far, read at block <span className="font-mono text-[13px]">{vault.block.toLocaleString("en-US")}</span>.
      </p>
      <VaultLine vault={vault.address} />
      {vault.rows.length > 0 && (
        <ul className="mt-3 grid gap-3">
          {vault.rows.map((r) => (
            <OwnLock key={r.id.toString()} r={r} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

export async function Board() {
  await connection();
  const { rows, positions, complete } = await readBoard();
  const now = nowSec();
  return (
    <>
      {!complete && (
        <p role="status" className="mb-4 rounded-panel border border-partly/40 bg-partly/10 p-4 text-sm leading-5">
          One of the lock sources did not answer, so this list may be missing tokens. Reload in a minute.
        </p>
      )}
      {rows.length ? (
        <ol className="grid gap-3">
          {rows.map((r, i) => (
            <Row key={r.key} r={r} rank={i + 1} now={now} />
          ))}
        </ol>
      ) : (
        <div className="rounded-panel border border-dashed border-line-strong p-6 md:p-8">
          <p className="font-display text-[32px] leading-none font-bold uppercase">No locks to rank yet</p>
          <p className="mt-3 max-w-xl text-base leading-6 text-ink-2">
            A token lands here when at least {MIN_PERCENT}% of its supply is locked and the lock opens in {MIN_DAYS} days or more. Smaller and shorter locks do not rank.
          </p>
        </div>
      )}
      {positions.length > 0 && (
        <section aria-labelledby="positions" className="mt-10">
          <h2 id="positions" className="label">
            Liquidity positions locked in Q-Lock
          </h2>
          <ul className="mt-3 grid gap-2">
            {positions.map((p) => (
              <Position key={p.key} p={p} now={now} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
