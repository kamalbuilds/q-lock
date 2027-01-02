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

/** "until 31 Jan 2027", or that only a first part opens then. A null date never opens. */
export const untilWords = (at: bigint | null, parts: boolean, say = (sec: bigint) => fmtDate(isoOf(sec))) => (at === null ? "for good" : parts ? `opening in parts from ${say(at)}` : `until ${say(at)}`);

/** What happens to a wallet-key lock on its date. */
export const pinkLine = (at: bigint | null, parts: boolean, wallets: number) => (at === null ? "Locked for good." : parts ? `The next part of it opens ${fmtDate(isoOf(at))}.` : `From ${fmtDate(isoOf(at))} the ${lockingWallets(wallets)} can take it.`);

const place = (on: string) => `${on === "PinkLock" ? "on" : "in"} ${on}`;

/** A pool's locked share. nearest is null when it never opens, several when parts of it open on different days. */
export type PoolShare = { pair: readonly [{ symbol: string }, { symbol: string }]; percent: number; nearest: bigint | null; several: boolean; on: string; exchange: string; holds: string | null; share: number };
export const poolLine = (p: PoolShare) =>
  `${fmtPercent(p.percent)} of a ${p.pair.map((s) => s.symbol.slice(0, 14)).join("/")} pool on ${p.exchange} is locked ${place(p.on)} ${p.nearest === null ? "for good" : `until ${fmtDate(isoOf(p.nearest))}${p.several ? " at the earliest" : ""}`}.`;

/** Beside every pool line: nearly all of a pool can be locked while little is in it, and a coin can have other pools. */
export const poolHolds = (p: PoolShare) => `That pool holds ${p.holds ? `${p.holds}, ` : ""}${fmtPercent(p.share)} of supply.`;

export const soonLine = (s: Soon) => `${fmtPercent(s.percent)} of supply ${place(s.on)} opens ${fmtDate(isoOf(s.at))}, too soon to count.`;

/** What a coin without a counted lock is called, on its page, its card and its posts. */
export const noLockTitle = (s: LockStatus & { state: "not_locked" }) => (s.soon ? `Lock opens ${fmtDate(isoOf(s.soon.at))}` : s.note ? "Under 1% locked" : "No supply lock found");

/** What was found for a coin without a counted lock. It asks nobody for anything: a launch wallet may hold none of it. */
export const noLockText = (c: { tag: string; status: LockStatus & { state: "not_locked" }; lockers: string; pool: PoolShare | null; launch: number | null }) =>
  [
    c.status.soon ? `${c.tag}: ${soonLine(c.status.soon)}` : c.status.note ? `${c.tag}: under 1% of supply locked on ${c.lockers}.` : `No supply lock found for ${c.tag} on ${c.lockers} (1% or more, 7 days or longer).`,
    c.pool && `${poolLine(c.pool)} ${poolHolds(c.pool)}`,
    c.launch !== null && `The launch wallet holds ${c.launch >= 0.01 ? fmtPercent(c.launch) : "0%"}. Other wallets are not checked.`,
    TAGS,
  ]
    .filter(Boolean)
    .join("\n");

/** The post that asks for a lock, on a coin with none that counts. A lock the page names is named here too. open: the vault can take one. */
export const askText = (tag: string, status: LockStatus & { state: "not_locked" }, open: boolean) =>
  `Dev of ${tag}: ${status.soon ? soonLine(status.soon) : status.note ? "under 1% of your supply is locked." : "holders cannot see a lock on your supply."} ${open ? "Lock it with Q-Lock" : "Make your key file on Q-Lock now and lock it the day the vault opens"}, so everyone can check.`;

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

/** A coin with more than one lock: each locker with its whole share and its first date, whoever made the newest lock. */
export function coinText(c: { symbol: string; shares: { percent: number; on: "Q-Lock" | "PinkLock"; at: bigint | null; parts: boolean }[]; free: Free }): string {
  const [first] = c.shares;
  const list = c.shares.map((s, i) => `${fmtPercent(s.percent)}${i ? "" : " of supply locked"} ${place(s.on)} ${untilWords(s.at, s.parts, dateTime)}`).join(", ");
  return [`$${c.symbol}: ${list}.`, c.shares.length === 1 && whoOpens({ locker: first.on, permanent: first.at === null }), freeLine(c.free), TAGS].filter(Boolean).join("\n");
}
