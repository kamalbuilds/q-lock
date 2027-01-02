import { unstable_cache } from "next/cache";
import { connection } from "next/server";
import { erc20Abi, type Address } from "viem";
import { client } from "@/lib/scan";
import { positionKind } from "@/lib/vault/config";
import { readPositions } from "@/lib/vault/position";
import { findLockEvent, readLock, readPayout } from "@/lib/vault/read";
import { shortAddress } from "../../components/address";
import { fmtAmount, fmtDate, fmtHolds, fmtLeft, fmtPercent } from "../../components/format";
import { type Figure, INK, logoData, MUTED, OG, WARN, OgBar, OgFigures, ogImage, OgKeys, OgPlain, OgProof } from "../../components/og";
import { isLoose, isoOf, nowSec, percentOf } from "../../components/proof";
import { LOOSE, TONE } from "../../components/token-icon";
import { after, byLaunch, readLockKey, vaultOrNull } from "../../components/vault-data";
import { checkedAt, releasedAt } from "../../t/facts";

export const alt = "A lock in the Q-Lock vault on X Layer";
export const size = OG;
export const contentType = "image/png";

// a release never changes, so it is searched for once and kept; a search that fails is not kept
const releaseTime = unstable_cache(
  async (vault: Address, id: string, lockedAtBlock: string, block: string) => String(await releasedAt(client, vault, { id: BigInt(id), lockedAtBlock: BigInt(lockedAtBlock), block: BigInt(block) })),
  ["released-v1"],
  { revalidate: false },
);

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const vault = vaultOrNull();
  const lock = vault && /^\d{1,20}$/.test(id) ? await readLock(client, BigInt(id), vault).catch(() => null) : null;
  if (!vault || !lock) return ogImage(<OgPlain title="Token locks" line="Opened by a post-quantum key file, never by a wallet." />);
  const read = <T,>(p: Promise<T>) => p.catch(() => null);
  const erc20 = { address: lock.token, abi: erc20Abi } as const;
  const [publicKey, logo, symbol, decimals, supply, balance, event, made, payout, launched] = await Promise.all([
    lock.released ? null : readLockKey(lock, vault),
    lock.isNFT ? null : logoData(lock.token),
    lock.isNFT ? null : read(client.readContract({ ...erc20, functionName: "symbol" })),
    lock.isNFT ? null : read(client.readContract({ ...erc20, functionName: "decimals" })),
    lock.isNFT ? null : read(client.readContract({ ...erc20, functionName: "totalSupply" })),
    lock.isNFT ? null : read(client.readContract({ ...erc20, functionName: "balanceOf", args: [lock.creator], blockNumber: lock.block })),
    // an emptied lock holds nothing, so what it held comes from the transaction that made it
    lock.released ? read(findLockEvent(client, lock, vault)) : null,
    lock.released ? read(client.getBlock({ blockNumber: lock.lockedAtBlock })) : null,
    // a token can take back part of what was locked
    lock.isNFT || lock.released ? null : read(readPayout(client, lock.token, lock.amount, vault)),
    lock.isNFT || lock.released ? null : byLaunch(lock.token, [lock.creator], after(4000)),
  ]);
  const inside = lock.isNFT && positionKind(lock.token) ? ((await readPositions(client, [{ manager: lock.token, tokenId: lock.tokenId }], lock.block).catch(() => [null]))[0] ?? null) : null;
  const holds = inside && !inside.empty && !lock.released ? fmtHolds(inside.pair) : null;
  const on = (at: bigint) => fmtDate(isoOf(at));
  const held = lock.isNFT ? null : lock.released ? (event?.amount ?? null) : (payout?.pays ?? lock.amount);
  const percent = supply && held !== null ? percentOf(held, supply) : 0;
  // the share is what a holder asks about; the amount stands in for it when it rounds to nothing
  const share = lock.isNFT ? `#${lock.tokenId}` : percent >= 0.01 ? fmtPercent(percent) : held !== null && decimals !== null ? fmtAmount(held, decimals) : "Lock";
  const free = supply && balance !== null ? percentOf(balance, supply) : null;
  const loose: Figure[] =
    free === null ? [] : free >= 0.01 ? [{ n: fmtPercent(free), label: "free to sell", sub: "in the locking wallet", color: isLoose(free) ? LOOSE : INK }] : [{ n: "0%", label: "more in the locking wallet", color: MUTED }];
  const ours: Figure = lock.released
    ? { n: share, label: "released", sub: "from Q-Lock", color: TONE.quantum }
    : { n: share, label: inside?.empty ? "empty position in Q-Lock" : "locked in Q-Lock", sub: lock.permanent ? "for good" : lock.unlockTime > nowSec() ? `until ${on(lock.unlockTime)}` : `key can open it since ${on(lock.unlockTime)}`, color: TONE.quantum };
  const figures = !lock.released && free !== null && free > percent ? [...loose, ours] : [ours, ...loose];
  const out = lock.released ? await read(releaseTime(vault, id, String(lock.lockedAtBlock), String(lock.block))) : null;
  const lasted = out !== null && made ? Number(BigInt(out) - made.timestamp) : null;
  return ogImage(
    <OgProof
      logo={logo}
      letters={lock.isNFT ? "LP" : [...(symbol ?? "?")].slice(0, 2).join("").toUpperCase()}
      symbol={lock.isNFT ? `${positionKind(lock.token) ?? "NFT"} position` : `$${(symbol ?? shortAddress(lock.token)).slice(0, 14)}`}
      // this card is about one lock: the coin's own card adds up all of them
      contract={`${shortAddress(lock.token)}, lock ${id} only`}
      kind="quantum"
      state={lock.released ? "not_locked" : "locked"}
      parts={lock.released || lock.isNFT ? undefined : { quantum: percent, wallet: 0, free }}
      beside={<OgFigures figures={figures} tight={!!publicKey} />}
    >
      {!lock.released && !lock.isNFT && <OgBar quantum={percent} wallet={0} free={free ?? 0} rest="outside this lock and its wallet" />}
      {holds && <div style={{ display: "flex", fontSize: 32, color: MUTED }}>Holds {holds}.</div>}
      <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: -0.8 }}>
        {inside?.empty && !lock.released
          ? "There is no liquidity in this position."
          : lock.released
          ? lasted !== null
            ? `Held ${lasted >= 86_400 ? `${Math.floor(lasted / 86_400)} days` : fmtLeft(lasted)}. Released ${on(BigInt(out!))}.`
            : `It could not be opened before ${on(lock.unlockTime)}.`
          : lock.permanent
            ? "Nobody can open this. Not even the wallet that locked it."
            : launched
              ? "Steal the dev's wallet. This still won't open."
              : "Steal the wallet that locked it. This still won't open."}
      </div>
      {launched === false && <div style={{ display: "flex", fontSize: 28, color: WARN }}>Not locked by the launch wallet.</div>}
      {lock.released && (
        <div style={{ display: "flex", fontSize: 32, color: MUTED }}>
          {made ? `Locked ${on(made.timestamp)}. ` : ""}Opened with its post-quantum key file.
        </div>
      )}
      {publicKey && <OgKeys hex={publicKey} name="This lock's post-quantum key" />}
    </OgProof>,
    checkedAt(new Date().toISOString(), lock.block),
  );
}
