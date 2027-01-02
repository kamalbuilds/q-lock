import { connection } from "next/server";
import { erc20Abi } from "viem";
import { client } from "@/lib/scan";
import { positionKind } from "@/lib/vault/config";
import { readLock } from "@/lib/vault/read";
import { shortAddress } from "../../components/address";
import { fmtAmount, fmtDate, fmtPercent } from "../../components/format";
import { logoData, MUTED, OG, OgFacts, OgKey, OgLock, ogImage, OgPlain, SITE } from "../../components/og";
import { isoOf, percentOf } from "../../components/proof";
import { TONE } from "../../components/token-icon";
import { readLockKey, vaultOrNull } from "../../components/vault-data";

export const alt = "A lock in the Q-Lock vault on X Layer";
export const size = OG;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const vault = vaultOrNull();
  const lock = vault && /^\d{1,20}$/.test(id) ? await readLock(client, BigInt(id), vault).catch(() => null) : null;
  if (!vault || !lock) return ogImage(<OgPlain title="Q-Lock" line="Only a post-quantum key opens it." />, SITE);
  const read = <T,>(p: Promise<T>) => p.catch(() => null);
  const [key, logo, symbol, decimals, supply] = await Promise.all([
    readLockKey(lock, vault),
    lock.isNFT ? null : logoData(lock.token),
    lock.isNFT ? null : read(client.readContract({ address: lock.token, abi: erc20Abi, functionName: "symbol" })),
    lock.isNFT ? null : read(client.readContract({ address: lock.token, abi: erc20Abi, functionName: "decimals" })),
    lock.isNFT ? null : read(client.readContract({ address: lock.token, abi: erc20Abi, functionName: "totalSupply" })),
  ]);
  const name = lock.isNFT ? (positionKind(lock.token) ?? "NFT") : (symbol ?? shortAddress(lock.token));
    const percent = supply ? percentOf(lock.isNFT ? 0n : lock.amount, supply) : 0;
  const amount = lock.isNFT || decimals === null ? null : fmtAmount(lock.amount, decimals);
  // the share is what a holder asks about; the amount stands in for it when it rounds to nothing
  const head = lock.isNFT ? `#${lock.tokenId}` : percent >= 0.01 ? fmtPercent(percent) : (amount ?? "Locked");
  const share = percent >= 0.01 && amount ? `locked, ${amount}` : "locked";
  return ogImage(
    <div style={{ display: "flex", flexDirection: "column", width: "100%", gap: 32 }}>
      <div style={{ display: "flex", width: "100%", alignItems: "center", gap: 56 }}>
        <OgLock logo={logo} letters={lock.isNFT ? "LP" : [...name].slice(0, 2).join("").toUpperCase()} kind="quantum" state={lock.released ? "not_locked" : "locked"} size={176} />
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", fontSize: 48, fontWeight: 800, letterSpacing: -1 }}>{lock.isNFT ? `${name} position` : `$${name.slice(0, 16)}`}</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 24 }}>
            <div style={{ display: "flex", fontSize: 128, fontWeight: 800, letterSpacing: -5, lineHeight: 1.05, color: TONE.quantum }}>{lock.released ? "Released" : head}</div>
            {!lock.released && <div style={{ display: "flex", fontSize: 40, lineHeight: 1, color: MUTED, paddingBottom: 24 }}>{share}</div>}
          </div>
          <OgFacts
            facts={[
              ["Opens", lock.released ? "Done" : lock.permanent ? "Never" : fmtDate(isoOf(lock.unlockTime))],
              ["Opens with", lock.permanent ? "Nothing" : "Post-quantum key"],
              ["Contract", shortAddress(lock.token)],
            ]}
          />
        </div>
      </div>
      {key && !lock.released && <OgKey hex={key} />}
    </div>,
    SITE,
  );
}
