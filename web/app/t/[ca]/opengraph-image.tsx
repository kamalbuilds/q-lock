import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { connection } from "next/server";
import { ScanError, scanToken } from "@/lib/scan";
import { diagnoseAddress, shortAddress } from "../../components/address";
import { fmtAmount, fmtDate, fmtPercent } from "../../components/format";
import { TONE, WORD } from "../../components/lock-status";
import { Padlock } from "../../components/padlock";
import { isoOf } from "../../components/proof";
import { OPENS_WITH, readProof } from "../../components/vault-data";

export const alt = "Q-Lock proof for an X Layer token";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const GROUND = "#09090b";
const INK = "#fafafa";
const MUTED = "#a1a1aa";

const fonts = () =>
  Promise.all(["BarlowCondensed-Bold.ttf", "IBMPlexMono-Medium.ttf"].map((f) => readFile(join(process.cwd(), "app/components/fonts", f)))).then(([display, mono]) => [
    { name: "Barlow", data: display, weight: 700 as const, style: "normal" as const },
    { name: "Plex Mono", data: mono, weight: 500 as const, style: "normal" as const },
  ]);

export default async function Image({ params }: { params: Promise<{ ca: string }> }) {
  await connection();
  const raw = decodeURIComponent((await params).ca);
  const d = diagnoseAddress(raw);
  let body;
  if (!d.ok) body = <Plain title="Not an address" line={d.message} />;
  else {
    try {
      const scan = await scanToken(d.address);
      const now = BigInt(Math.floor(Date.now() / 1000));
      const proof = await readProof(scan, now);
      const { status } = proof;
      const tone = TONE[status.state];
      const counted = proof.locks.filter((l) => !l.skip);
      const first = counted[0];
      const j = proof.judgement;
      const lines: [string, string][] = [];
      if (j && j.locked > 0n && scan.decimals.value !== null) {
        lines.push(["Locked", `${fmtAmount(j.locked, scan.decimals.value)} ${scan.symbol.value ?? ""}`.trim()]);
        lines.push(["Unlocks", j.nearest === null ? "Never" : fmtDate(isoOf(j.nearest))]);
        if (first) lines.push(["Opens with", OPENS_WITH[first.locker]]);
        if (first?.pq) lines.push(["Key fingerprint", `${first.pq.hash.slice(0, 18)}...${first.pq.hash.slice(-8)}`]);
      } else lines.push(["Contract", shortAddress(scan.address)]);
      const headline = j && j.locked > 0n ? fmtPercent(j.percent) : null;
      body = (
        <div style={{ display: "flex", width: "100%", height: "100%", padding: 56 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between" }}>
            <Mark />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontFamily: "Barlow", fontWeight: 700, fontSize: 132, lineHeight: 1, color: INK }}>{scan.symbol.value ?? shortAddress(scan.address)}</div>
              <div style={{ display: "flex", fontSize: 30, color: MUTED, marginTop: 8 }}>{scan.name.value ?? "Unnamed token"} · {shortAddress(scan.address)}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {lines.map(([k, v]) => (
                <div key={k} style={{ display: "flex", alignItems: "baseline", gap: 16 }}>
                  <div style={{ display: "flex", width: 190, fontSize: 22, color: MUTED, textTransform: "uppercase", letterSpacing: 2 }}>{k}</div>
                  <div style={{ display: "flex", fontFamily: "Plex Mono", fontWeight: 500, fontSize: 28, color: INK }}>{v}</div>
                </div>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 420, marginLeft: 40, padding: 36, borderRadius: 20, border: `2px solid ${tone}`, background: GROUND }}>
            <Padlock state={status.state} size={150} tone={tone} forImage ground={GROUND} />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontFamily: "Barlow", fontWeight: 700, fontSize: 84, lineHeight: 0.95, color: tone, textTransform: "uppercase" }}>{WORD[status.state]}</div>
              {headline && <div style={{ display: "flex", fontFamily: "Barlow", fontWeight: 700, fontSize: 52, color: INK, marginTop: 10 }}>{headline} of supply</div>}
            </div>
          </div>
        </div>
      );
    } catch (e) {
      if (!(e instanceof ScanError)) throw e;
      body = <Plain title="No token here" line={e.code === "not_a_contract" ? "Nothing is deployed at this address on X Layer." : "This contract does not answer as a token."} />;
    }
  }
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: GROUND, color: INK, fontFamily: "Plex Mono" }}>{body}</div>,
    { ...size, fonts: await fonts() },
  );
}

function Mark() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <Padlock state="locked" size={34} tone={INK} forImage ground={GROUND} />
      <div style={{ display: "flex", fontFamily: "Barlow", fontWeight: 700, fontSize: 38, letterSpacing: 4, color: INK }}>Q-LOCK</div>
    </div>
  );
}

function Plain({ title, line }: { title: string; line: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", padding: 56 }}>
      <Mark />
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontFamily: "Barlow", fontWeight: 700, fontSize: 110, color: INK, textTransform: "uppercase" }}>{title}</div>
        <div style={{ display: "flex", fontSize: 30, color: MUTED, marginTop: 12 }}>{line}</div>
      </div>
      <div style={{ display: "flex", fontSize: 22, color: MUTED }}>Locked supply on X Layer</div>
    </div>
  );
}
