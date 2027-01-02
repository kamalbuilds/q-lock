import type { Hex } from "viem";

const COLS = 92;
const TIERS = [0.16, 0.36, 0.64, 1];

/** A key as four paths, one per brightness: a cell for each byte, brighter for a higher value. */
export function platePaths(hex: Hex, cols = COLS): { rows: number; paths: { d: string; opacity: number }[] } {
  const bytes = hex.slice(2).match(/../g)!.map((h) => parseInt(h, 16));
  return {
    rows: Math.ceil(bytes.length / cols),
    paths: TIERS.map((opacity, t) => ({ opacity, d: bytes.map((b, i) => (b >> 6 === t ? `M${i % cols} ${Math.floor(i / cols)}h.72` : "")).join("") })),
  };
}

/** A key drawn byte by byte. Plates shown together have the same columns, so the sizes of two keys can be compared by eye. */
export function KeyPlate({ hex, tone, label, cols = COLS, className = "" }: { hex: Hex; tone: "quantum" | "wallet"; label: string; /** more columns make a flatter plate */ cols?: number; className?: string }) {
  const { rows, paths } = platePaths(hex, cols);
  return (
    <svg role="img" aria-label={label} viewBox={`0 -.4 ${cols} ${rows + 0.2}`} className={`block w-full ${tone === "quantum" ? "text-ice" : "text-steel"} ${className}`}>
      {paths.map(({ d, opacity }) => (
        <path key={opacity} d={d} stroke="currentColor" strokeWidth=".72" opacity={opacity} />
      ))}
    </svg>
  );
}

/** How many bytes a public key has. */
export const bytesOf = (hex: Hex) => ((hex.length - 2) / 2).toLocaleString("en-US");
