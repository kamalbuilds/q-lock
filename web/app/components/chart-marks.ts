import type { Candle } from "../../lib/market.ts";

export type Mark = { at: number; quantum: boolean };

/** Each lock on the candle it was made in, one mark per candle. Locks older than the first candle have none, so they are counted. */
export function placeMarks(candles: Candle[], marks: Mark[]): { placed: { time: number; quantum: boolean; n: number }[]; before: number } {
  const byTime = new Map<number, { time: number; quantum: boolean; n: number }>();
  let before = 0;
  for (const m of marks) {
    if (!candles.length) break;
    if (m.at < candles[0][0]) {
      before++;
      continue;
    }
    const time = candles.findLast((c) => c[0] <= m.at)![0];
    const had = byTime.get(time);
    byTime.set(time, { time, quantum: m.quantum || !!had?.quantum, n: (had?.n ?? 0) + 1 });
  }
  return { placed: [...byTime.values()].sort((a, b) => a.time - b.time), before };
}

/** The bar that fills a screen without squeezing: a two-day-old coin in 5 minutes, an old one in days. */
export function barFor(ageSec: number | null): "5m" | "15m" | "1h" | "4h" | "1d" {
  if (ageSec === null) return "1h";
  const days = ageSec / 86_400;
  return days < 1 ? "5m" : days < 4 ? "15m" : days < 14 ? "1h" : days < 60 ? "4h" : "1d";
}
