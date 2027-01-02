import { txUrl } from "./address.ts";
import { fmtAmount, fmtDate, fmtPercent } from "./format.ts";
import { isoOf, lockingWallets, type LockStatus, type Soon } from "./proof.ts";

export const postUrl = (text: string, url: string) => `https://x.com/intent/post?${new URLSearchParams({ text, url })}`;

export const telegramUrl = (text: string, url: string) => `https://t.me/share/url?${new URLSearchParams({ url, text })}`;

type Shared = { locker: "Q-Lock" | "PinkLock"; amount: bigint; unlockTime: bigint; permanent: boolean; steps?: boolean; tx: string | null };
/** What the wallets behind the locks hold outside them, in percent of supply. */
type Free = { percent: number; wallets: number } | null;

const TAGS = "#XLayer #PostQuantum #抗量子"; // the tag X Layer's quantum-meme posts already use

const dateTime = (sec: bigint) => {
  const at = isoOf(sec);
  return `${fmtDate(at)} ${at.slice(11, 16)} UTC`;
};

const freeLine = (free: Free | undefined) => {
  if (!free) return null;
  const [who, s] = [`The ${lockingWallets(free.wallets)}`, free.wallets > 1 ? "" : "s"];
  return `${who} ${free.percent >= 0.01 ? `still hold${s} ${fmtPercent(free.percent)} unlocked` : `hold${s} nothing else of it`}. Other wallets are not checked.`;
};

const whoOpens = (l: Pick<Shared, "locker" | "permanent">) =>
  l.permanent ? (l.locker === "Q-Lock" ? "Nobody can open it, not even the wallet that locked it." : null) : l.locker === "Q-Lock" ? "Opens only with a post-quantum key. A stolen wallet key can't." : "Opens with the owner's wallet key.";

/** A locked liquidity position as a post. */
export const positionText = (p: { what: string; unlockTime: bigint; permanent: boolean; tx: string | null }) =>
  [`${p.what} locked in Q-Lock ${p.permanent ? "for good" : `until ${dateTime(p.unlockTime)}`}.`, whoOpens({ locker: "Q-Lock", permanent: p.permanent }), p.tx && `Tx: ${txUrl(p.tx)}`, TAGS].filter(Boolean).join("\n");

const place = (on: string) => `${on === "PinkLock" ? "on" : "in"} ${on}`;

/** A pool's locked share. nearest is null when it never opens, several when parts of it open on different days. */
export type PoolShare = { pair: readonly [{ symbol: string }, { symbol: string }]; percent: number; nearest: bigint | null; several: boolean; on: string };
export const poolLine = (p: PoolShare) =>
  `${fmtPercent(p.percent)} of the ${p.pair.map((s) => s.symbol.slice(0, 14)).join("/")} pool is locked ${place(p.on)} ${p.nearest === null ? "for good" : `until ${fmtDate(isoOf(p.nearest))}${p.several ? " at the earliest" : ""}`}.`;

export const soonLine = (s: Soon) => `${fmtPercent(s.percent)} of supply ${place(s.on)} opens ${fmtDate(isoOf(s.at))}, too soon to count.`;

/** What a coin without a counted lock is called, on its page, its card and its posts. */
export const noLockTitle = (s: LockStatus & { state: "not_locked" }) => (s.soon ? `Lock opens ${fmtDate(isoOf(s.soon.at))}` : s.note ? "Under 1% locked" : "No supply lock found");

/** What was found for a coin without a counted lock. It asks nobody for anything: a launch wallet may hold none of it. */
export const noLockText = (c: { tag: string; status: LockStatus & { state: "not_locked" }; lockers: string; pool: PoolShare | null; launch: number | null }) =>
  [
    c.status.soon ? `${c.tag}: ${soonLine(c.status.soon)}` : c.status.note ? `${c.tag}: under 1% of supply locked on ${c.lockers}.` : `No supply lock found for ${c.tag} on ${c.lockers} (1% or more, 7 days or longer).`,
    c.pool && poolLine(c.pool),
    c.launch !== null && `The launch wallet holds ${c.launch >= 0.01 ? fmtPercent(c.launch) : "0%"}. Other wallets are not checked.`,
    TAGS,
  ]
    .filter(Boolean)
    .join("\n");

/** The proof as a post: token, amount, unlock time, what the wallet still holds, transaction. */
export function shareText(l: Shared, t: { symbol: string; decimals: number; percent: number; free?: Free }): string {
  let until = "for good";
  if (!l.permanent) {
    const when = dateTime(l.unlockTime);
    until = l.steps ? `until at least ${when}, then opening in steps` : `until ${when}`;
  }
  const share = t.percent >= 0.01 ? ` (${fmtPercent(t.percent)} of supply)` : "";
  return [
    `${fmtAmount(l.amount, t.decimals)} $${t.symbol}${share} locked in ${l.locker} ${until}.`,
    whoOpens(l),
    freeLine(t.free),
    l.tx && `Tx: ${txUrl(l.tx)}`,
    TAGS,
  ]
    .filter(Boolean)
    .join("\n");
}

/** A coin with both kinds of lock: one post names each locker with its own share and date. A null date never opens. */
export function mixedText(m: { symbol: string; quantum: number; quantumUntil: bigint | null; pink: number; pinkUntil: bigint | null; free: Free }): string {
  const until = (at: bigint | null) => (at === null ? "for good" : `until ${dateTime(at)}`);
  return [`$${m.symbol}: ${fmtPercent(m.quantum)} of supply locked in Q-Lock ${until(m.quantumUntil)}, ${fmtPercent(m.pink)} on PinkLock ${until(m.pinkUntil)}.`, freeLine(m.free), TAGS].filter(Boolean).join("\n");
}
