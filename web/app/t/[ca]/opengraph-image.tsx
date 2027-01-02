import { connection } from "next/server";
import { ScanError, scanToken } from "@/lib/scan";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { fmtDate, fmtPercent } from "../../components/format";
import { type Figure, INK, logoData, MUTED, OG, WARN, OgBar, OgFigures, ogImage, OgKeys, OgPlain, OgProof } from "../../components/og";
import { isLoose, isoOf, kindOf, lockingWallets, lookedFor, nowSec } from "../../components/proof";
import { noLockTitle, poolLine, soonLine } from "../../components/share";
import { LOOSE, TONE } from "../../components/token-icon";
import { after, byLaunch, readDev, readProof } from "../../components/vault-data";
import { LOCKERS } from "../../components/vault-note";
import { checkedAt } from "../facts";

export const alt = "What is locked of an X Layer coin, and what the wallet behind the lock or the launch still holds";
export const size = OG;
export const contentType = "image/png";

const Line = ({ text, size = 40, color }: { text: string; size?: number; color?: string }) => <div style={{ display: "flex", fontSize: size, lineHeight: 1.25, color, textWrap: "balance" }}>{text}</div>;

/** How long a card waits to learn who launched the coin. Sites that fetch it give up after a few seconds. */
const LAUNCH_MS = 4000;

export default async function Image({ params }: { params: Promise<{ ca: string }> }) {
  await connection();
  const d = diagnoseAddress(decodeURIComponent((await params).ca));
  if (!d.ok) return ogImage(<OgPlain title="Not an address" line={d.message} />);
  const scan = await scanToken(d.address).catch((e) => {
    if (e instanceof ScanError) return e;
    throw e;
  });
  if (scan instanceof ScanError)
    return ogImage(
      scan.code === "rpc_unavailable" ? <OgPlain title="Not read" line="X Layer did not answer. Try again in a minute." /> : <OgPlain title="No coin here" line="No coin at this address on X Layer." />,
    );
  const [proof, logo] = await Promise.all([readProof(scan, nowSec()), logoData(scan.address)]);
  const { status } = proof;
  const percent = proof.judgement?.percent ?? 0;
  const quantum = proof.quantumPercent;
  const checked = checkedAt(scan.scannedAt, scan.block);
  const on = (at: bigint) => fmtDate(isoOf(at));
  const coin = {
    logo,
    letters: [...(scan.symbol.value ?? "?")].slice(0, 2).join("").toUpperCase(),
    symbol: `$${(scan.symbol.value ?? shortAddress(scan.address)).slice(0, 14)}`,
    contract: shortAddress(scan.address),
  };

  if (status.state === "unavailable")
    return ogImage(
      <OgProof {...coin} kind="unknown" state="unavailable" beside={<div style={{ display: "flex", fontSize: 96, fontWeight: 800, letterSpacing: -4 }}>Locks not read</div>}>
        <Line text="The lockers did not answer. Try again in a minute." color={MUTED} />
      </OgProof>,
      checked.replace("Checked", "Tried"),
    );

  if (status.state === "not_locked") {
    const dev = await readDev(scan.address, BigInt(scan.totalSupply.value?.raw ?? 0), BigInt(scan.block));
    const pool = proof.pools?.[0];
    const sells = dev !== null && dev.percent >= 0.01;
    return ogImage(
      <OgProof
        {...coin}
        kind="none"
        state="not_locked"
        beside={
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", fontSize: sells ? 64 : 84, fontWeight: 800, letterSpacing: sells ? -2 : -3, lineHeight: 1.1 }}>{noLockTitle(status)}</div>
            {sells && <OgFigures figures={[{ n: fmtPercent(dev.percent), label: "in the launch wallet", sub: "free to sell", color: isLoose(dev.percent) ? LOOSE : INK }]} />}
          </div>
        }
      >
        {sells && <OgBar quantum={0} wallet={0} free={dev.percent} />}
        {status.soon && <Line text={soonLine(status.soon)} size={32} />}
        {pool && <Line text={poolLine(pool)} size={32} />}
        {dev && !sells && <Line text={`The wallet that launched it holds none of it.${pool || status.soon ? " Other wallets are not checked." : ""}`} size={pool || status.soon ? 28 : 40} color={pool || status.soon ? MUTED : undefined} />}
        {dev && !sells && !pool && !status.soon && <Line text="Other wallets are not checked." size={32} color={MUTED} />}
        {status.note && <Line text={status.note} size={26} color={MUTED} />}
        <Line text={lookedFor(LOCKERS)} size={26} color={MUTED} />
        {proof.pools === null && <Line text="Locked pools could not be read." size={26} color={MUTED} />}
      </OgProof>,
      checked,
    );
  }

  const pink = percent - quantum;
  const mixed = quantum > 0 && pink > 0;
  const free = proof.held?.percent ?? null;
  const until = (at: bigint | null) => (at === null ? "for good" : `until ${on(at)}`);
  const lockers: Figure[] = mixed
    ? [
        { n: fmtPercent(quantum), label: "in Q-Lock", sub: until(proof.opens.quantum), color: TONE.quantum },
        { n: fmtPercent(pink), label: "on PinkLock", sub: until(proof.opens.wallet), color: TONE.wallet },
      ]
    : quantum > 0
      ? [{ n: fmtPercent(percent), label: "locked in Q-Lock", sub: until(proof.opens.quantum), color: TONE.quantum }]
      : [{ n: fmtPercent(percent), label: "locked on PinkLock", sub: until(proof.opens.wallet), color: TONE.wallet }];
  const held = proof.held?.wallets ?? 1;
  const theWallets = `${held > 1 ? "" : "the "}${lockingWallets(held)}`;
  const loose: Figure[] =
    free === null
      ? []
      : free >= 0.01
        ? [{ n: fmtPercent(free), label: "free to sell", sub: `in ${theWallets}`, color: isLoose(free) ? LOOSE : INK }]
        : [{ n: "0%", label: `more in ${theWallets}`, color: MUTED }];
  // the larger share leads, except that a card with both lockers always starts with ours
  const figures = !mixed && free !== null && free > percent ? [...loose, ...lockers] : [...lockers, ...loose];
  // the line and the key speak for the whole number above them, so no wallet may open a part of it
  const key = !mixed && quantum > 0 ? proof.locks.find((l) => l.pq?.signed && !l.skip)?.pq?.signed?.publicKey : undefined;

  const launched = proof.makers.length ? await byLaunch(scan.address, proof.makers, after(LAUNCH_MS)) : null;

  return ogImage(
    <OgProof {...coin} kind={kindOf(percent, quantum)} state={status.state} parts={{ quantum, wallet: pink, free }} beside={<OgFigures figures={figures} tight={!!key} />}>
      <OgBar quantum={quantum} wallet={pink} free={free ?? 0} />
      {!mixed && quantum > 0 && (
        <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: -0.8 }}>{proof.opens.quantum === null ? "Nobody can open this. Not even the wallet that locked it." : launched ? "Steal the dev's wallet. This still won't open." : "Steal the wallet that locked it. This still won't open."}</div>
      )}
      {launched === false && <Line text={mixed ? "The Q-Lock share was not locked by the launch wallet." : "Not locked by the launch wallet."} size={28} color={WARN} />}
      {quantum === 0 && <Line text={proof.opens.wallet === null ? "Locked for good." : `From ${on(proof.opens.wallet)} the locking wallet can take it.`} />}
      {proof.notes.length > 0 && <Line text="One locker did not answer, so more may be locked." size={28} color={MUTED} />}
      {key && <OgKeys hex={key} name={proof.locks.filter((l) => l.pq && !l.skip).length > 1 ? "The newest lock's post-quantum key" : "This lock's post-quantum key"} />}
    </OgProof>,
    checked,
  );
}
