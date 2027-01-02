import { keccak256, type Hex } from "viem";
import { PERMANENT } from "../../lib/vault/config.ts";
import { fmtDate } from "../components/format.ts";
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
