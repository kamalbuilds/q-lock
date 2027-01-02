import { connection } from "next/server";
import { ScanError, scanToken } from "@/lib/scan";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { fmtDate, fmtPercent } from "../../components/format";
import { logoData, MUTED, OG, OgCoin, OgFacts, ogImage, OgPlain, OgQuantum } from "../../components/og";
import { isoOf, nowSec } from "../../components/proof";
import { TONE } from "../../components/token-icon";
import { readProof } from "../../components/vault-data";

export const alt = "What is locked of an X Layer coin, and what opens it";
export const size = OG;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ ca: string }> }) {
  await connection();
  const d = diagnoseAddress(decodeURIComponent((await params).ca));
  if (!d.ok) return ogImage(<OgPlain title="Not an address" line={d.message} />, "Token check");
  const scan = await scanToken(d.address).catch((e) => {
    if (e instanceof ScanError) return e;
    throw e;
  });
  if (scan instanceof ScanError)
    return ogImage(<OgPlain title="No token here" line={scan.code === "not_a_contract" ? "Nothing is deployed at this address on X Layer." : scan.code === "rpc_unavailable" ? "X Layer did not answer. Try again in a minute." : "This contract does not answer as a token."} />, "Token check");
  const [proof, logo] = await Promise.all([readProof(scan, nowSec()), logoData(scan.address)]);
  const { status } = proof;
  const percent = proof.judgement?.percent ?? 0;
  const quantum = proof.quantumPercent;
  const ticker = `$${(scan.symbol.value ?? shortAddress(scan.address)).slice(0, 14)}`;
  const letters = [...(scan.symbol.value ?? "?")].slice(0, 2).join("").toUpperCase();
  const on = (at: bigint | null) => (at === null ? "never" : fmtDate(isoOf(at)));
  const locked = status.state === "locked" || status.state === "partly_locked";

  // the line and the key speak for the whole number above them, so no wallet key may open a part of it
  if (locked && quantum >= percent) {
    const at = proof.opens.quantum;
    return ogImage(
      <OgQuantum logo={logo} letters={letters} symbol={ticker} contract={shortAddress(scan.address)} head={fmtPercent(percent)} note={at === null ? "locked for good" : `locked until ${on(at)}`} publicKey={proof.locks.find((l) => l.pq?.signed && !l.skip)?.pq?.signed?.publicKey} permanent={at === null} />,
      "Q-Lock",
    );
  }

  const mixed = locked && quantum > 0;
  const held = proof.held && proof.held.percent >= 0.01 ? fmtPercent(proof.held.percent) : null;
  const head = locked ? fmtPercent(percent) : status.state === "unavailable" ? "Not read" : status.state === "not_locked" && status.note ? "Under 1%" : "No lock";
  const line = mixed
    ? "A stolen wallet opens only the PinkLock part."
    : locked
      ? "Anyone with the dev's wallet can open it."
      : status.state === "unavailable"
        ? "The lockers did not answer. Try again in a minute."
        : "Nothing in Q-Lock or PinkLock stops the dev from selling.";
  const facts: [string, string][] = mixed
    ? [
        [`${fmtPercent(quantum)} in Q-Lock`, `until ${on(proof.opens.quantum)}`],
        [`${fmtPercent(percent - quantum)} on PinkLock`, `until ${on(proof.opens.wallet)}`],
      ]
    : locked
      ? [["Opens", on(proof.opens.wallet)], ...(held ? [["Same wallet, not locked", held] as [string, string]] : [])]
      : [];
  return ogImage(
    <div style={{ display: "flex", width: "100%", alignItems: "center", gap: 64 }}>
      <OgCoin logo={logo} letters={letters} size={264} />
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 20 }}>
          <div style={{ display: "flex", fontSize: 48, fontWeight: 800, letterSpacing: -1 }}>{ticker}</div>
          <div style={{ display: "flex", fontSize: 28, color: MUTED }}>{shortAddress(scan.address)}</div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 128, fontWeight: 800, letterSpacing: -5, lineHeight: 1.05, color: locked ? TONE.wallet : status.state === "unavailable" ? TONE.unknown : TONE.none }}>{head}</div>
          {locked && <div style={{ display: "flex", fontSize: 40, lineHeight: 1, color: MUTED, paddingBottom: 24 }}>locked</div>}
        </div>
        <div style={{ display: "flex", fontSize: 36, lineHeight: 1.25, marginTop: 12 }}>{line}</div>
        {facts.length > 0 && <OgFacts facts={facts} />}
      </div>
    </div>,
    mixed ? "Q-Lock" : locked ? "Locked on PinkLock" : "Lock check",
  );
}
