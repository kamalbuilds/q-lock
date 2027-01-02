import { SAMPLE_KEY } from "./components/key-compare";
import { MUTED, OG, ogImage, OgKeys } from "./components/og";
import { TONE } from "./components/token-icon";

export const alt = "Q-Lock: post-quantum token locks on X Layer";
export const size = OG;
export const contentType = "image/png";

export default function Image() {
  return ogImage(
    <div style={{ display: "flex", flexDirection: "column", width: "100%", gap: 40 }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 104, fontWeight: 800, letterSpacing: -4, lineHeight: 1.05 }}>Can the dev dump?</div>
        <div style={{ display: "flex", fontSize: 104, fontWeight: 800, letterSpacing: -4, lineHeight: 1.05, color: TONE.quantum }}>Can a hacker?</div>
        <div style={{ display: "flex", fontSize: 36, color: MUTED, marginTop: 16 }}>Post-quantum token locks on X Layer</div>
      </div>
      <OgKeys hex={SAMPLE_KEY} name="A Q-Lock key" />
    </div>,
    "Q-Lock",
  );
}
