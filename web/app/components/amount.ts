import { parseUnits } from "viem";

/**
 * A typed amount as a plain decimal, or null when it cannot be read in only one way.
 * "1,5" is one and a half. "1,000" is a thousand to one person and one to another, so it is refused rather than guessed.
 */
export function plainAmount(text: string): string | null {
  const t = text.trim();
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(t) || /^[1-9]\d{0,2},\d{3}$/.test(t)) return null;
  return t.replace(",", ".");
}

/** A plain amount with separators, for reading only: 5000000.25 as 5,000,000.25. */
export const grouped = (plain: string) => plain.replace(/^\d+/, (n) => n.replace(/\B(?=(\d{3})+$)/g, ","));

/** A plain "2" meaning 2% of supply, in raw units. Rounds up, so a typed 1% is never a hair under 1%. */
export function percentOfSupply(plain: string, supply: bigint): bigint {
  const whole = 100n * 10n ** 18n;
  return (supply * parseUnits(plain, 18) + whole - 1n) / whole;
}
