import { explorerUrl } from "./address";
import { verifiedSource, type Locker } from "./vault-data";

export const LockerChip = ({ locker }: { locker: Locker }) => <span className={locker === "Q-Lock" ? "chip chip-own" : "chip"}>{locker}</span>;

/** The vault's own address, and its source once a verifier confirms it matches. */
export async function VaultLine({ vault }: { vault: string }) {
  const source = await verifiedSource(vault as `0x${string}`);
  return (
    <p className="flex flex-wrap items-center gap-x-5 text-sm text-ink-2">
      <span>
        Q-Lock vault{" "}
        <a className="inline-flex min-h-11 items-center font-mono text-[13px] break-all text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={explorerUrl(vault)} target="_blank" rel="noopener noreferrer">
          {vault}
          <span className="sr-only"> (opens the explorer)</span>
        </a>
      </span>
      {source && (
        <a className="inline-flex min-h-11 items-center font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink" href={source} target="_blank" rel="noopener noreferrer">
          Verified source
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </p>
  );
}
