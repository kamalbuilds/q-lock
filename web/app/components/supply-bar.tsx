import { fmtPercent } from "./format";
import { supplyParts } from "./proof";

/** Total supply as one bar: ice opens with a post-quantum key, steel with a wallet key, the dark rest is not counted as locked. */
export function SupplyBar({ quantum, wallet, tall = false }: { quantum: number; wallet: number; tall?: boolean }) {
  // a sliver that exists must be visible
  const w = (n: number) => `${n > 0 ? Math.max(n, 1) : 0}%`;
  return (
    <span aria-hidden="true" className={`free flex w-full overflow-hidden ${tall ? "h-2 rounded-chip" : "h-1.5 rounded-full"}`}>
      <span className="h-full bg-ice" style={{ width: w(quantum) }} />
      <span className="h-full bg-steel" style={{ width: w(wallet) }} />
    </span>
  );
}

export function SupplyLegend({ quantum, wallet }: { quantum: number; wallet: number }) {
  const tone = ["bg-ice", "bg-steel", "free"];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {supplyParts(quantum, wallet).map(
        ([label, n], i) =>
          n > 0 && (
            <li key={label} className="flex items-center gap-2">
              <span aria-hidden="true" className={`h-2 w-2 rounded-[2px] ${tone[i]}`} />
              {label} <span className="font-semibold text-ink">{fmtPercent(n)}</span>
            </li>
          ),
      )}
    </ul>
  );
}
