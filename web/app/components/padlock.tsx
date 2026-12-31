export type LockState = "locked" | "partly_locked" | "not_locked" | "unavailable" | "idle";

/** shackle lift in degrees: 0 is shut, negative swings the free end up and out */
export const ANGLE: Record<LockState, number> = { locked: 0, partly_locked: -16, not_locked: -38, unavailable: 0, idle: -38 };

const PIVOT = "30 50";

/**
 * The card's hero. Shut, open or half open is the answer; colour comes from the parent's --tone.
 * forImage draws with SVG attributes only so next/og can render it; the web version animates the shackle.
 */
export function Padlock({ state, size, className, tone, forImage = false, ground = "#09090b" }: { state: LockState; size: number; className?: string; tone?: string; forImage?: boolean; ground?: string }) {
  const angle = ANGLE[state];
  const color = tone ?? "var(--tone, #a1a1aa)";
  const unknown = state === "unavailable";
  const shackle = (
    <path d="M30 50 V34 a18 18 0 0 1 36 0 V50" fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={unknown ? "3 9" : undefined} />
  );
  return (
    <svg className={className} width={size} height={(size * 112) / 96} viewBox="0 0 96 112" aria-hidden="true" focusable="false">
      {forImage ? (
        <g transform={`rotate(${angle} ${PIVOT})`}>{shackle}</g>
      ) : (
        <g
          className={unknown ? undefined : "shackle"}
          style={{ transform: `rotate(${angle}deg)`, transformOrigin: "30px 50px", ["--from" as string]: `${state === "locked" ? ANGLE.not_locked : 0}deg` }}
        >
          {shackle}
        </g>
      )}
      <rect x="14" y="48" width="68" height="54" rx="10" fill={unknown ? "none" : color} stroke={unknown ? color : "none"} strokeWidth="4" strokeDasharray={unknown ? "6 6" : undefined} />
      {unknown ? (
        <>
          <path d="M41 70 a7 7 0 1 1 10 6.4 c-2 1.2 -3 2.4 -3 4.6" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" />
          <circle cx="48" cy="90" r="3" fill={color} />
        </>
      ) : (
        <>
          <circle cx="48" cy="70" r="7" fill={ground} />
          <rect x="45" y="72" width="6" height="16" rx="3" fill={ground} />
        </>
      )}
    </svg>
  );
}
