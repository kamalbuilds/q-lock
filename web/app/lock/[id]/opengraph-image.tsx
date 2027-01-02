import { connection } from "next/server";
import { erc20Abi } from "viem";
import { client } from "@/lib/scan";
import { positionKind } from "@/lib/vault/config";
import { readLock } from "@/lib/vault/read";
import { shortAddress } from "../../components/address";
import { fmtAmount, fmtDate, fmtPercent } from "../../components/format";
import { logoData, OG, ogImage, OgPlain, OgQuantum } from "../../components/og";
import { isoOf, percentOf } from "../../components/proof";
import { readLockKey, vaultOrNull } from "../../components/vault-data";

export const alt = "A lock in the Q-Lock vault on X Layer";
export const size = OG;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const vault = vaultOrNull();
  const lock = vault && /^\d{1,20}$/.test(id) ? await readLock(client, BigInt(id), vault).catch(() => null) : null;
  if (!vault || !lock) return ogImage(<OgPlain title="Token locks" line="Opened by a post-quantum key file, never by a wallet." />, "Q-Lock");
  const read = <T,>(p: Promise<T>) => p.catch(() => null);
  const erc20 = { address: lock.token, abi: erc20Abi } as const;
  const [publicKey, logo, symbol, decimals, supply] = await Promise.all([
    readLockKey(lock, vault),
    lock.isNFT ? null : logoData(lock.token),
    lock.isNFT ? null : read(client.readContract({ ...erc20, functionName: "symbol" })),
    lock.isNFT ? null : read(client.readContract({ ...erc20, functionName: "decimals" })),
    lock.isNFT ? null : read(client.readContract({ ...erc20, functionName: "totalSupply" })),
  ]);
  const name = lock.isNFT ? `${positionKind(lock.token) ?? "NFT"} position` : `$${(symbol ?? shortAddress(lock.token)).slice(0, 14)}`;
  if (lock.released) return ogImage(<OgPlain title="Released" line={`Lock ${id}, ${name}. Opened with its post-quantum key file.`} />, "Q-Lock");
  const percent = supply && !lock.isNFT ? percentOf(lock.amount, supply) : 0;
  const amount = lock.isNFT || decimals === null ? null : fmtAmount(lock.amount, decimals);
  // the share is what a holder asks about; the amount stands in for it when it rounds to nothing
  const head = lock.isNFT ? `#${lock.tokenId}` : percent >= 0.01 ? fmtPercent(percent) : (amount ?? "Locked");
  return ogImage(
    <OgQuantum logo={logo} letters={lock.isNFT ? "LP" : [...(symbol ?? "?")].slice(0, 2).join("").toUpperCase()} symbol={name} contract={shortAddress(lock.token)} head={head} note={lock.permanent ? "locked for good" : `locked until ${fmtDate(isoOf(lock.unlockTime))}`} publicKey={publicKey} permanent={lock.permanent} />,
    "Q-Lock",
  );
}
