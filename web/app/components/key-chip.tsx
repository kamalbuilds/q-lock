import { Key, ShieldCheck } from "@phosphor-icons/react/dist/ssr";
import { fmtPercent } from "./format";

/** What opens the lock, in two words, with the share it speaks for when that is not everything. */
export const KeyChip = ({ quantum, share }: { quantum: boolean; share?: number }) =>
  quantum ? (
    <span className="chip chip-quantum">
      <ShieldCheck size={12} weight="fill" aria-hidden="true" /> {share !== undefined && fmtPercent(share)} Quantum-Locked
    </span>
  ) : (
    <span className="chip chip-wallet">
      <Key size={12} weight="fill" aria-hidden="true" /> {share !== undefined && fmtPercent(share)} Wallet key
    </span>
  );
