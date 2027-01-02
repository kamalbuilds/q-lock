import type { Hex } from "viem";

const COLS = 92;
const TIERS = [0.16, 0.36, 0.64, 1];

/** A key drawn byte by byte: one cell each, brighter for a higher value. Every plate has the same columns, so the sizes of two keys can be compared by eye. */
export function KeyPlate({ hex, tone, label, className = "" }: { hex: Hex; tone: "quantum" | "wallet"; label: string; className?: string }) {
  const bytes = hex.slice(2).match(/../g)!.map((h) => parseInt(h, 16));
  const paths = TIERS.map((_, t) => bytes.map((b, i) => (b >> 6 === t ? `M${i % COLS} ${Math.floor(i / COLS)}h.72` : "")).join(""));
  const rows = Math.ceil(bytes.length / COLS);
  return (
    <svg role="img" aria-label={label} viewBox={`0 -.4 ${COLS} ${rows + 0.2}`} className={`block w-full ${tone === "quantum" ? "text-ice" : "text-steel"} ${className}`}>
      {paths.map((d, i) => (
        <path key={i} d={d} stroke="currentColor" strokeWidth=".72" opacity={TIERS[i]} />
      ))}
    </svg>
  );
}

/** How many bytes a public key has. */
export const bytesOf = (hex: Hex) => ((hex.length - 2) / 2).toLocaleString("en-US");
