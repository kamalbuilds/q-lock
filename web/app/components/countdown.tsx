"use client";

import { useSyncExternalStore } from "react";
import { fmtLeftShort } from "./format";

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

/** Days, hours, minutes and seconds, each in its own cell. */
export function Countdown({ until }: { until: number }) {
  const now = useNow();
  const left = Math.max(0, until - now);
  const parts: [string, number][] = [
    ["days", Math.floor(left / 86400)],
    ["hrs", Math.floor((left % 86400) / 3600)],
    ["min", Math.floor((left % 3600) / 60)],
    ["sec", left % 60],
  ];
  return (
    <div role="timer" aria-live="off" aria-label={now ? `${parts[0][1]} days ${parts[1][1]} hours ${parts[2][1]} minutes ${parts[3][1]} seconds left` : "Time left"} className="grid max-w-sm grid-cols-4 gap-2">
      {parts.map(([unit, n]) => (
        <span key={unit} aria-hidden="true" className="rounded-control bg-raised py-2 text-center">
          <span className="block text-2xl leading-7 font-bold">{now ? String(n).padStart(2, "0") : "--"}</span>
          <span className="block text-[13px] leading-4 text-ink-2">{unit}</span>
        </span>
      ))}
    </div>
  );
}
