import { SAMPLE_KEY } from "./components/key-compare";
import { INK, MUTED, OG, ogImage, OgKeys } from "./components/og";
import { TONE } from "./components/token-icon";

export const alt = "Q-Lock: post-quantum token locks on X Layer";
export const size = OG;
export const contentType = "image/png";

export default function Image() {
  return ogImage(
    <div style={{ display: "flex", flexDirection: "column", width: "100%", gap: 28, paddingTop: 20 }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 76, fontWeight: 800, letterSpacing: -3, lineHeight: 1.05 }}>Can the dev dump?</div>
        <div style={{ display: "flex", fontSize: 76, fontWeight: 800, letterSpacing: -3, lineHeight: 1.05, color: TONE.quantum }}>Can a hacker?</div>
        <div style={{ display: "flex", fontSize: 32, color: INK, marginTop: 20 }}>Post-quantum token locks on X Layer</div>
        <div style={{ display: "flex", fontSize: 28, lineHeight: 1.3, color: MUTED, marginTop: 6 }}>An ordinary lock opens with a wallet key, which thieves steal and quantum computers are expected to break. A Q-Lock needs a post-quantum key file.</div>
      </div>
      <OgKeys hex={SAMPLE_KEY} name="Q-Lock key" />
    </div>,
  );
}
