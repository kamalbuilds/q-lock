import { keccak256, type Hex } from "viem";
import { PERMANENT } from "../../lib/vault/config.ts";
import type { Traits } from "../../lib/vault/traits.ts";
import { fmtAmount, fmtDate } from "../components/format.ts";
import { isoOf } from "../components/proof.ts";

/** The name says which coin and when, so a dev with several key files picks the right one. */
export function keyFileName(symbol: string | null | undefined, unlockTime: bigint, mlDsaPk: Hex): string {
  const coin = [...(symbol ?? "").replace(/[^\p{L}\p{N}]/gu, "")].slice(0, 24).join("") || "coin";
  const when = unlockTime === PERMANENT ? "permanent" : fmtDate(isoOf(unlockTime)).replaceAll(" ", "-");
  return `qlock-${coin}-${when}-${keccak256(mlDsaPk).slice(2, 10)}.json`;
}

/** The opening time with its zone, and the visitor's own clock when that reads differently. timeZone is for tests. */
export function opensAt(unlockTime: bigint, timeZone?: string): { utc: string; local: string | null } {
  const iso = isoOf(unlockTime);
  const date = new Date(iso);
  const wall = (zone: string | undefined, named = false) =>
    new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zone, ...(named && { timeZoneName: "short" }) }).format(date);
  return { utc: `${fmtDate(iso)}, ${iso.slice(11, 16)} UTC`, local: wall(timeZone) === wall("UTC") ? null : wall(timeZone, true) };
}

/** What a token does that can make a release pay less, or later. Said before anything is signed. */
export const traitText = (t: Traits, symbol: string, decimals: number): string[] => [
  ...(t.elastic ? [`${symbol} changes balances by itself. What it adds while locked stays in the vault for good, and if it shrinks, a release pays less than you locked.`] : []),
  ...(t.limit !== null ? [`${symbol} allows at most ${fmtAmount(t.limit, decimals)} in one transfer, so a bigger lock has to be released in parts.`] : []),
  ...(t.delay ? [`${symbol} makes a sender wait between transfers. All its releases leave from the vault, so yours may have to wait for someone else's.`] : []),
];

/** Whether a ticker was typed out. Tickers come with odd capitals and look-alike forms: what counts is that it was typed, not how. */
export const sameWord = (typed: string, word: string) => !!word.trim() && typed.trim().normalize("NFKC").toLowerCase() === word.trim().normalize("NFKC").toLowerCase();
