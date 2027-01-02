import { vaultAddress, VaultConfigError } from "@/lib/vault/config";

/** False until the vault has an address. */
export function vaultOpen(): boolean {
  try {
    return !!vaultAddress();
  } catch (e) {
    if (e instanceof VaultConfigError) return false;
    throw e;
  }
}

/** One line beside every button that leads to a lock. Gone the day the vault opens. That an early key works later is tested in test/vault/proof.test.ts. */
export const VaultNote = ({ className = "" }: { className?: string }) => (vaultOpen() ? null : <p className={`text-sm leading-5 text-ink-2 ${className}`}>The vault is not open yet. A key file you make today will work the day it opens.</p>);
