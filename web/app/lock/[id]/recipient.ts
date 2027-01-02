import { getAddress, isAddress, type Address } from "viem";

/** Where a release goes, or what is wrong with it. Mixed case carries a check of its own, and a release cannot be called back. */
export function recipientOf(text: string): { address: Address } | { error: string } {
  const t = text.trim();
  if (!/^0x[0-9a-f]{40}$/i.test(t)) return { error: "An address starts with 0x and is 42 characters long." };
  const mixed = /[a-f]/.test(t) && /[A-F]/.test(t);
  if (mixed && !isAddress(t)) return { error: "The capital letters in this address do not match its built-in check, so a character may be wrong. Copy it again from your wallet." };
  return { address: getAddress(t.toLowerCase()) };
}
