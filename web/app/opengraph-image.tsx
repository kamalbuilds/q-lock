import { connection } from "next/server";
import { fmtPercent } from "./components/format";
import { logoData, MUTED, OG, OgLock, ogImage } from "./components/og";
import { kindOf, stateOf } from "./components/proof";
import { readBoard } from "./components/vault-data";

export const alt = "Q-Lock: can the dev dump?";
export const size = OG;
export const contentType = "image/png";

export default async function Image() {
  await connection();
  const rows = (await readBoard()).rows.sort((a, b) => (b.market?.liquidityUsd ?? -1) - (a.market?.liquidityUsd ?? -1)).slice(0, 3);
  const logos = await Promise.all(rows.map((r) => logoData(r.token)));
  return ogImage(
    <div style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between" }}>
      <div style={{ display: "flex", flexDirection: "column", width: 600 }}>
        <div style={{ display: "flex", fontSize: 128, fontWeight: 800, letterSpacing: -5, lineHeight: 1 }}>Can the dev dump?</div>
        <div style={{ display: "flex", fontSize: 32, color: MUTED, marginTop: 24, lineHeight: 1.35 }}>Live locks on X Layer, and the key that opens each one.</div>
      </div>
      <div style={{ display: "flex", gap: 32 }}>
        {rows.map((r, i) => (
          <div key={r.token} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
            <OgLock logo={logos[i]} letters={[...(r.symbol ?? "?")].slice(0, 2).join("").toUpperCase()} kind={kindOf(r.percent, r.quantum)} state={stateOf(r.percent)} size={128} />
            <div style={{ display: "flex", fontSize: 32, fontWeight: 800 }}>{fmtPercent(r.percent)}</div>
          </div>
        ))}
      </div>
    </div>,
    "qlock-xlayer.vercel.app",
  );
}
