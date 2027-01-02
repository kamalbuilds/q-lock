"use client";

import { useSyncExternalStore } from "react";
import { fmtLeft, fmtLeftShort } from "./format";

const tick = (f: () => void) => {
  const t = setInterval(f, 1000);
  return () => clearInterval(t);
};
/** Unix seconds, ticking. 0 on the server, where pages are cached and a clock would lie. */
export const useNow = () => useSyncExternalStore(tick, () => Math.floor(Date.now() / 1000), () => 0);

/** "29d 17h" for rows. Amber inside the last week. */
export function TimeLeft({ until }: { until: number }) {
  const now = useNow();
  if (!now) return <span className="inline-block h-4 w-14 rounded bg-raised align-middle" />;
  const left = until - now;
  return <span className={left < 7 * 86400 ? "text-warn" : undefined}>{left <= 0 ? "Open now" : fmtLeftShort(left)}</span>;
}

/** "28 days 20 hours", the largest way a page says how long is left. */
export function Countdown({ until }: { until: number }) {
  const now = useNow();
  return (
    <p role="timer" aria-live="off" className="text-2xl leading-8 font-bold tracking-[-0.01em]">
      {now ? fmtLeft(until - now) : <span className="inline-block h-6 w-44 rounded bg-raised align-middle" />}
    </p>
  );
}
