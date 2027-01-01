import { fmtPercent } from "./format";

/** Total supply as one bar: ice opens with a post-quantum key, steel with a wallet key, hatched is free to move. */
export function SupplyBar({ quantum, wallet, tall = false }: { quantum: number; wallet: number; tall?: boolean }) {
  // a sliver that exists must be visible
  const w = (n: number) => `${n > 0 ? Math.max(n, 1) : 0}%`;
  return (
    <span aria-hidden="true" className={`free flex w-full overflow-hidden ${tall ? "h-4 rounded-[5px]" : "h-1.5 rounded-full"}`}>
      <span className="h-full bg-ice" style={{ width: w(quantum) }} />
      <span className="h-full bg-steel" style={{ width: w(wallet) }} />
    </span>
  );
}

export function SupplyLegend({ quantum, wallet }: { quantum: number; wallet: number }) {
  const rows: [string, string, number][] = [
    ["bg-ice", "Post-quantum key", quantum],
    ["bg-steel", "Wallet key", wallet],
    ["free", "Free to move", Math.max(0, 100 - quantum - wallet)],
  ];
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
      {rows
        .filter(([, , n]) => n > 0)
        .map(([c, label, n]) => (
          <li key={label} className="flex items-center gap-2">
            <span aria-hidden="true" className={`h-3 w-3 rounded-[3px] ${c}`} />
            {label} <span className="font-semibold text-ink">{fmtPercent(n)}</span>
          </li>
        ))}
    </ul>
  );
}
