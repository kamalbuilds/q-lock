import { Key, ShieldCheck } from "@phosphor-icons/react/dist/ssr";

/** What opens the lock, in two words. */
export const KeyChip = ({ quantum }: { quantum: boolean }) =>
  quantum ? (
    <span className="chip chip-quantum">
      <ShieldCheck size={14} weight="fill" aria-hidden="true" /> Quantum-Locked
    </span>
  ) : (
    <span className="chip chip-wallet">
      <Key size={14} weight="fill" aria-hidden="true" /> Wallet key
    </span>
  );
