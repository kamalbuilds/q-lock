import { SealCheck } from "@phosphor-icons/react/dist/ssr";
import { explorerUrl, shortAddress } from "./address";
import { CopyButton } from "./copy";
import { verifiedSource } from "./vault-data";

/** The vault's own address, and its source once a verifier confirms it matches. */
export async function VaultLine({ vault }: { vault: string }) {
  const source = await verifiedSource(vault as `0x${string}`);
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
      <span className="whitespace-nowrap">Q-Lock vault</span>
      <a className="link inline-flex min-h-11 items-center font-mono" href={explorerUrl(vault)} target="_blank" rel="noopener noreferrer">
        {shortAddress(vault)}
        <span className="sr-only"> (opens the explorer)</span>
      </a>
      <CopyButton text={vault} what="Vault address" />
      {source && (
        <a className="link inline-flex min-h-11 items-center gap-1 font-semibold" href={source} target="_blank" rel="noopener noreferrer">
          <SealCheck size={16} className="text-up" aria-hidden="true" /> Verified source
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </p>
  );
}
