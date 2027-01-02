import { formatUnits } from "viem";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
/** What stands in for a number nobody reports. */
export const NONE = "--";

export const fmtPercent = (n: number) => `${n.toFixed(n < 10 ? 2 : 1)}%`;

/** Dollars, short: $1.52M, $2.96K, $12.30. */
export function fmtUsd(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return NONE;
  if (n > 0 && n < 0.01) return "<$0.01";
  return n >= 1000 ? `$${compact.format(n)}` : `$${n.toFixed(2)}`;
}

const three = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 });
/** Dollars for a small tile, three figures: $691K, $1.52M, $84. */
export const fmtUsdShort = (n: number) => `$${three.format(n)}`;

const SUB = "₀₁₂₃₄₅₆₇₈₉";

/** A token price. Three or more zeros after the point collapse to a subscript count: $0.0₄1481. */
export function fmtPrice(n: number | null): string {
  if (n === null || !Number.isFinite(n) || n < 0) return NONE;
  if (n === 0) return "$0.00";
  if (n >= 0.99995) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const [digits, exp] = n.toExponential(3).split("e-");
  const zeros = Number(exp) - 1;
  const figures = digits.replace(".", "");
  if (zeros < 3) return `$0.${"0".repeat(zeros)}${figures}`;
  return `$0.0${[...String(zeros)].map((d) => SUB[Number(d)]).join("")}${figures}`;
}

/** Signed change over a period: +12.4%, -3.10%. */
export function fmtChange(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return NONE;
  const s = Math.abs(n).toFixed(Math.abs(n) >= 100 ? 0 : 2);
  return Number(s) === 0 ? "0.00%" : `${n > 0 ? "+" : "-"}${s}%`;
}

/** Green up, red down, as on every trading page. */
export const toneOf = (n: number | null | undefined) => (!n || fmtChange(n) === "0.00%" ? "text-ink-2" : n > 0 ? "text-up" : "text-down");

/** Time since something happened, one unit: 45m, 3h, 9d, 4mo, 2y. */
export function fmtAge(sec: number): string {
  const s = Math.max(0, sec);
  if (s < 60) return `${Math.floor(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  const d = Math.floor(s / 86_400);
  return d < 60 ? `${d}d` : d < 365 ? `${Math.floor(d / 30)}mo` : `${Math.floor(d / 365)}y`;
}

/** Token amount from raw units, compact above 10,000 (1.2M). */
export const fmtAmount = (raw: bigint, decimals: number) => compactNumber(Number(formatUnits(raw, decimals)));

/** What a position holds, as "12.3 USDC and 0.4 WOKB". Null when an amount is missing. */
export const fmtHolds = (pair: readonly { symbol: string; amount: bigint | null; decimals: number }[]) => (pair.some((s) => s.amount === null) ? null : pair.map((s) => `${fmtAmount(s.amount!, s.decimals)} ${s.symbol}`).join(" and "));

/** A count of tokens: three figures under one, grouped up to 10,000, compact above. */
export function compactNumber(n: number): string {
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

/** fmtLeft for a table cell: "71d 4h", "2y 2mo". */
export const fmtLeftShort = (sec: number) => fmtLeft(sec).replace(/ years?/, "y").replace(/ months?/, "mo").replace(/ days?/, "d").replace(/ hours?/, "h").replace(/ minutes?/, "m");

export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const fmtTime = (iso: string) => `${new Date(iso).toISOString().slice(11, 19)} UTC`;
