import { fmtDate, fmtPercent } from "./format";
import { MIN_PERCENT } from "./proof";
import { Padlock, type LockState } from "./padlock";

/** What the vault says about a token. The card renders whatever it is given and never invents a lock. */
export type LockStatus =
  | { state: "locked"; lockedPercent: number; unlocksAt: string | null; vaultUrl?: string }
  | { state: "partly_locked"; lockedPercent: number; unlocksAt: string | null; vaultUrl?: string }
  | { state: "not_locked"; note?: string }
  | { state: "unavailable"; reason: string };

const WORD: Record<LockStatus["state"], string> = {
  locked: "Locked",
  partly_locked: "Partly locked",
  not_locked: "No lock found",
  unavailable: "Lock unknown",
};

/** A note on a token that is not locked means a lock exists but is too small to count. */
export const wordOf = (s: LockStatus) => (s.state === "not_locked" && s.note ? `Under ${MIN_PERCENT}% locked` : WORD[s.state]);

/** Hex tones for the image, where CSS variables do not exist. */
export const TONE: Record<LockStatus["state"], string> = {
  locked: "#4ade80",
  partly_locked: "#fbbf24",
  not_locked: "#f87171",
  unavailable: "#a1a1aa",
};

/** unlocksAt null means the lock never opens. */
export function lockSentence(s: LockStatus): { main: string; extra?: string } {
  switch (s.state) {
    case "locked":
      return s.unlocksAt === null
        ? { main: `${fmtPercent(s.lockedPercent)} of the supply is locked for good.`, extra: "No date opens it." }
        : { main: `${fmtPercent(s.lockedPercent)} of the supply is locked until ${fmtDate(s.unlocksAt)}.`, extra: "Nobody can pull it out before then." };
    case "partly_locked":
      return s.unlocksAt === null
        ? { main: `Only ${fmtPercent(s.lockedPercent)} of the supply is locked, for good.`, extra: "The rest can move." }
        : { main: `Only ${fmtPercent(s.lockedPercent)} of the supply is locked, until ${fmtDate(s.unlocksAt)}.`, extra: "The rest can move." };
    case "not_locked":
      return s.note ? { main: s.note, extra: "The rest can move." } : { main: "Nothing in Q-Lock or PinkLock.", extra: "We found nothing that stops the dev from selling." };
    case "unavailable":
      return { main: s.reason, extra: "Until a lock shows here, treat the dev as free to sell." };
  }
}

export function LockPlate({ status, askHref }: { status: LockStatus; askHref: string }) {
  const { main, extra } = lockSentence(status);
  const vaultUrl = status.state === "locked" || status.state === "partly_locked" ? status.vaultUrl : undefined;
  return (
    <section className="plate flex flex-col gap-4 rounded-panel p-4 md:justify-between md:gap-6 md:p-6" data-state={status.state} aria-labelledby="lock-verdict">
      <div className="flex items-center gap-4 md:flex-col md:items-start md:gap-6">
        <Padlock className="h-auto w-16 shrink-0 md:w-28" state={status.state as LockState} size={112} />
        <div>
          <p className="label">Supply lock</p>
          <h2 id="lock-verdict" className="tone mt-1 font-display text-[44px] leading-[0.92] font-bold tracking-[0.01em] uppercase md:text-[64px]">
            {wordOf(status)}
          </h2>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <p className="text-base leading-6 text-ink">
          {main} {extra && <span className="text-ink-2">{extra}</span>}
        </p>
        {status.state === "not_locked" && !status.note && (
          <a className="btn btn-primary" href={askHref} target="_blank" rel="noopener noreferrer">
            Ask the dev to lock
            <span className="sr-only"> (opens X)</span>
          </a>
        )}
        {vaultUrl && (
          <a className="btn btn-secondary" href={vaultUrl} target="_blank" rel="noopener noreferrer">
            See the lock onchain
          </a>
        )}
      </div>
    </section>
  );
}
