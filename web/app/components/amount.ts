/**
 * A typed amount as a plain decimal, or null when it cannot be read in only one way.
 * "1,5" is one and a half. "1,000" is a thousand to one person and one to another, so it is refused rather than guessed.
 */
export function plainAmount(text: string): string | null {
  const t = text.trim();
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(t) || /^[1-9]\d{0,2},\d{3}$/.test(t)) return null;
  return t.replace(",", ".");
}
