import { connection } from "next/server";
import { ScanError, scanToken } from "@/lib/scan";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { fmtDate, fmtPercent } from "../../components/format";
import { logoData, MUTED, OG, OgLock, ogImage } from "../../components/og";
import { isoOf, kindOf, nowSec } from "../../components/proof";
import { TONE, type LockKind } from "../../components/token-icon";
import { readProof } from "../../components/vault-data";

export const alt = "Q-Lock proof for an X Layer token";
export const size = OG;
export const contentType = "image/png";

const SITE = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://qlock-xlayer.vercel.app").host;

const Plain = ({ title, line }: { title: string; line: string }) => (
  <div style={{ display: "flex", flexDirection: "column" }}>
    <div style={{ display: "flex", fontSize: 92, fontWeight: 800, letterSpacing: -3 }}>{title}</div>
    <div style={{ display: "flex", fontSize: 34, color: MUTED, marginTop: 16 }}>{line}</div>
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
  const head = locked ? `${fmtPercent(percent)} locked` : status.state === "unavailable" ? "Lock unknown" : status.state === "not_locked" && status.note ? "Under 1% locked" : "No lock found";
  const until = !locked ? null : judgement!.nearest === null ? "For good" : `Until ${fmtDate(isoOf(judgement!.nearest))}`;
  const line = status.state === "unavailable" ? "Lock records could not be read right now" : !locked ? "Nothing that counts stops the dev from selling" : quantum > 0 && quantum < percent ? "Part post-quantum key, part wallet key" : kind === "quantum" ? "Only a post-quantum key opens it" : "Opens with the owner's wallet key";
  return ogImage(
    <div style={{ display: "flex", width: "100%", alignItems: "center", gap: 72 }}>
      <OgLock logo={logo} letters={[...symbol].slice(0, 2).join("").toUpperCase()} kind={kind} state={status.state} size={262} />
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ display: "flex", fontSize: 46, fontWeight: 800, color: MUTED, letterSpacing: -1 }}>${symbol.slice(0, 16)}</div>
        <div style={{ display: "flex", fontSize: head.length > 13 ? 84 : 108, fontWeight: 800, letterSpacing: -4, lineHeight: 1.05, color: TONE[kind] }}>{head}</div>
        {until && <div style={{ display: "flex", fontSize: 42, marginTop: 8 }}>{until}</div>}
        <div style={{ display: "flex", width: "100%", height: 22, borderRadius: 7, overflow: "hidden", background: "#1d2126", marginTop: 30 }}>
          <div style={{ display: "flex", width: `${quantum}%`, height: 22, background: TONE.quantum }} />
          <div style={{ display: "flex", width: `${percent - quantum}%`, height: 22, background: TONE.wallet }} />
        </div>
        <div style={{ display: "flex", fontSize: 30, color: kind === "quantum" ? TONE.quantum : MUTED, marginTop: 22 }}>{line}</div>
        <div style={{ display: "flex", fontFamily: "Plex Mono", fontWeight: 500, fontSize: 22, color: MUTED, marginTop: 12 }}>{shortAddress(scan.address)} on X Layer</div>
      </div>
    </div>,
    SITE,
  );
}
