import { txUrl } from "./address.ts";
import { fmtAmount, fmtDate, fmtPercent } from "./format.ts";
import { isoOf } from "./proof.ts";

export const postUrl = (text: string, url: string) => `https://x.com/intent/post?${new URLSearchParams({ text, url })}`;

export const telegramUrl = (text: string, url: string) => `https://t.me/share/url?${new URLSearchParams({ url, text })}`;

type Shared = { locker: "Q-Lock" | "PinkLock"; amount: bigint; unlockTime: bigint; permanent: boolean; steps?: boolean; tx: string | null };

/** The proof as a post: token, amount, unlock time, transaction. */
export function shareText(l: Shared, t: { symbol: string; decimals: number; percent: number }): string {
  let until = "for good";
  if (!l.permanent) {
    const at = isoOf(l.unlockTime);
    const when = `${fmtDate(at)} ${at.slice(11, 16)} UTC`;
    until = l.steps ? `until at least ${when}, then opening in steps` : `until ${when}`;
  }
  const share = t.percent >= 0.01 ? ` (${fmtPercent(t.percent)} of supply)` : "";
  return [
    `${fmtAmount(l.amount, t.decimals)} $${t.symbol}${share} locked in ${l.locker} ${until}.`,
    l.permanent ? null : l.locker === "Q-Lock" ? "Opens only with a post-quantum key. A stolen wallet key can't." : "Opens with the owner's wallet key.",
    l.tx && `Tx: ${txUrl(l.tx)}`,
    "#XLayer #PostQuantum #抗量子", // the tag X Layer's quantum-meme posts already use
  ]
    .filter(Boolean)
    .join("\n");
}
