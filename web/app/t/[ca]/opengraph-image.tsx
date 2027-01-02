import { connection } from "next/server";
import { ScanError, scanToken } from "@/lib/scan";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { fmtDate, fmtPercent } from "../../components/format";
import { logoData, MUTED, OG, OgFacts, OgLock, ogImage } from "../../components/og";
import { isoOf, kindOf, nowSec } from "../../components/proof";
import { TONE, type LockKind } from "../../components/token-icon";
import { readProof } from "../../components/vault-data";

export const alt = "Q-Lock proof for an X Layer token";
export const size = OG;
export const contentType = "image/png";

const SITE = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://qlock-xlayer.vercel.app").host;

const Plain = ({ title, line }: { title: string; line: string }) => (
  <div style={{ display: "flex", flexDirection: "column" }}>
    <div style={{ display: "flex", fontSize: 128, fontWeight: 800, letterSpacing: -5, lineHeight: 1 }}>{title}</div>
    <div style={{ display: "flex", fontSize: 32, color: MUTED, marginTop: 32 }}>{line}</div>
  </div>
);

export default async function Image({ params }: { params: Promise<{ ca: string }> }) {
  await connection();
  const d = diagnoseAddress(decodeURIComponent((await params).ca));
  if (!d.ok) return ogImage(<Plain title="Not an address" line={d.message} />, SITE);
  const scan = await scanToken(d.address).catch((e) => {
    if (e instanceof ScanError) return e;
    throw e;
  });
  if (scan instanceof ScanError)
    return ogImage(<Plain title="No token here" line={scan.code === "not_a_contract" ? "Nothing is deployed at this address on X Layer." : "This contract does not answer as a token."} />, SITE);
  const [proof, logo] = await Promise.all([readProof(scan, nowSec()), logoData(scan.address)]);
  const { status, judgement } = proof;
  const percent = judgement?.percent ?? 0;
  const quantum = proof.quantumPercent;
  const kind: LockKind = status.state === "unavailable" ? "unknown" : kindOf(percent, quantum);
  const symbol = scan.symbol.value ?? shortAddress(scan.address);
  const locked = status.state === "locked" || status.state === "partly_locked";
  const dust = status.state === "not_locked" && !!status.note;
  const head = locked ? fmtPercent(percent) : status.state === "unavailable" ? "Not read" : dust ? "Under 1%" : "No lock";
  const facts: [string, string][] = locked
    ? [
        ["Unlocks", judgement!.nearest === null ? "Never" : fmtDate(isoOf(judgement!.nearest))],
        ["Opens with", quantum > 0 && quantum < percent ? "Two kinds of key" : kind === "quantum" ? "Post-quantum key" : "Wallet key"],
      ]
    : [["Checked", status.state === "unavailable" ? "Try again in a minute" : "Q-Lock and PinkLock"]];
  facts.push(["Contract", shortAddress(scan.address)]);
  return ogImage(
    <div style={{ display: "flex", width: "100%", alignItems: "center", gap: 72 }}>
      <OgLock logo={logo} letters={[...symbol].slice(0, 2).join("").toUpperCase()} kind={kind} state={status.state} size={248} />
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ display: "flex", fontSize: 48, fontWeight: 800, letterSpacing: -1 }}>{`$${symbol.slice(0, 16)}`}</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 152, fontWeight: 800, letterSpacing: -7, lineHeight: 1.05, color: TONE[kind] }}>{head}</div>
          {(locked || dust) && <div style={{ display: "flex", fontSize: 40, color: MUTED }}>locked</div>}
        </div>
        <div style={{ display: "flex", width: "100%", height: 16, borderRadius: 4, overflow: "hidden", background: "#2b3138", marginTop: 16 }}>
          <div style={{ display: "flex", width: `${quantum}%`, height: 16, background: TONE.quantum }} />
          <div style={{ display: "flex", width: `${percent - quantum}%`, height: 16, background: TONE.wallet }} />
        </div>
        <OgFacts facts={facts} />
      </div>
    </div>,
    SITE,
  );
}
