import { txUrl } from "./address.ts";
import { fmtAmount, fmtDate, fmtPercent } from "./format.ts";
import { isoOf, lockingWallets } from "./proof.ts";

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
  return free.percent >= 0.01 ? `${who} still hold${s} ${fmtPercent(free.percent)} unlocked.` : `${who} hold${s} nothing else of it. Other wallets are not checked.`;
};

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
    l.permanent ? null : l.locker === "Q-Lock" ? "Opens only with a post-quantum key. A stolen wallet key can't." : "Opens with the owner's wallet key.",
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
