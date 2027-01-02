import { fmtPercent } from "./format";
import { isLoose, supplyParts, type Held } from "./proof";

/** Total supply as one bar: ice opens with a post-quantum key, steel with a wallet key, red is free to sell from the wallet that locked, the dark rest is everything else. */
export function SupplyBar({ quantum, wallet, held, tall = false }: { quantum: number; wallet: number; held: number; tall?: boolean }) {
  // a share that prints as more than zero must be visible, one that does not must not be
  const w = (n: number) => `${n >= 0.01 ? Math.max(n, 1) : 0}%`;
  return (
    <span aria-hidden="true" className={`free flex w-full overflow-hidden ${tall ? "h-2 rounded-chip" : "h-1.5 rounded-full"}`}>
      <span className="h-full bg-ice" style={{ width: w(quantum) }} />
      <span className="h-full bg-steel" style={{ width: w(wallet) }} />
      <span className={`h-full ${isLoose(held) ? "bg-down" : "bg-ink-3"}`} style={{ width: w(held) }} />
    </span>
  );
}

export function SupplyLegend({ quantum, wallet, held }: { quantum: number; wallet: number; held: Held | null }) {
  const tone = ["bg-ice", "bg-steel", isLoose(held?.percent ?? null) ? "bg-down" : "bg-ink-3", "free"];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {supplyParts(quantum, wallet, held).map(
        ([label, n], i) =>
          n >= 0.01 && (
            <li key={label} className="flex items-center gap-2">
              <span aria-hidden="true" className={`h-2 w-2 rounded-[2px] ${tone[i]}`} />
              {label === "Everything else" ? "All other wallets and pools" : label} <span className="font-semibold text-ink">{fmtPercent(n)}</span>
            </li>
          ),
      )}
    </ul>
  );
}
