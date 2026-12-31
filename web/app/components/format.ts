import { formatUnits } from "viem";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });

export const fmtPercent = (n: number) => `${n.toFixed(n < 10 ? 2 : 1)}%`;

/** Token amount from raw units, compact above 10,000 (1.2M). */
export function fmtAmount(raw: bigint, decimals: number): string {
  const n = Number(formatUnits(raw, decimals));
  if (n > 0 && n < 1) return new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 }).format(n);
  return n >= 10_000 ? compact.format(n) : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Time left, two units at most: "71 days 4 hours". */
export function fmtLeft(sec: number): string {
  if (sec <= 0) return "now";
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d >= 365) return `${plural(Math.floor(d / 365), "year")} ${plural(Math.min(11, Math.floor((d % 365) / 30)), "month")}`;
  if (d > 0) return `${plural(d, "day")} ${plural(h, "hour")}`;
  if (h > 0) return `${plural(h, "hour")} ${plural(m, "minute")}`;
  return plural(Math.max(m, 1), "minute");
}

export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const fmtTime = (iso: string) => `${new Date(iso).toISOString().slice(11, 19)} UTC`;
