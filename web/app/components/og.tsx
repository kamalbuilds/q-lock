import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReactNode } from "react";
import { ImageResponse } from "next/og";
import { readLogo } from "@/lib/market";
import type { Address, Hex } from "viem";
import type { LockState } from "./proof";
import { WALLET_KEY } from "./key-compare";
import { platePaths } from "./key-plate";
import { Mark } from "./padlock";
import { SHACKLE, SWING, TONE, type LockKind } from "./token-icon";

export const OG = { width: 1200, height: 630 };
const INK = "#f4f5f6";
export const MUTED = "#a3aab2";
export const SITE = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://qlock-xlayer.vercel.app").host;

const load = (f: string) => readFile(join(process.cwd(), "app/components/fonts", f));
const fonts = async () => {
  const [semi, extra, mono] = await Promise.all([load("HankenGrotesk-SemiBold.ttf"), load("HankenGrotesk-ExtraBold.ttf"), load("IBMPlexMono-Medium.ttf")]);
  return [
    { name: "Hanken", data: semi, weight: 600 as const, style: "normal" as const },
    { name: "Hanken", data: extra, weight: 800 as const, style: "normal" as const },
    { name: "Plex Mono", data: mono, weight: 500 as const, style: "normal" as const },
  ];
};

/** The image renderer draws PNG, JPEG and GIF only. Anything else falls back to the ticker's letters. */
export async function logoData(address: Address): Promise<string | null> {
  const l = await readLogo(address);
  return l && l.type !== "image/webp" ? `data:${l.type};base64,${Buffer.from(l.bytes).toString("base64")}` : null;
}

export function OgLock({ logo, letters, kind, state, size }: { logo: string | null; letters: string; kind: LockKind; state: LockState; size: number }) {
  const tone = TONE[kind];
  return (
    <div style={{ display: "flex", position: "relative", width: size, height: size * 1.5 }}>
      <svg width={size * 1.4} height={size * 1.1} viewBox="-20 -10 140 110" style={{ position: "absolute", top: -size * 0.1, left: -size * 0.2 }}>
        <g transform={`rotate(${SWING[state]} 24 52)`}>
          <path d={SHACKLE} fill="none" stroke={tone} strokeWidth="11" strokeLinecap="round" strokeDasharray={state === "unavailable" ? "2 17" : undefined} />
        </g>
      </svg>
      <div style={{ display: "flex", position: "absolute", bottom: 0, left: 0, width: size, height: size, borderRadius: size * 0.22, border: `9px solid ${tone}`, background: "#1a1d21", overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a PNG, not a page
          <img src={logo} width={size - 18} height={size - 18} style={{ objectFit: "cover", borderRadius: size * 0.18 }} />
        ) : (
          <div style={{ display: "flex", fontSize: size * 0.34, fontWeight: 800, color: INK }}>{letters}</div>
        )}
      </div>
    </div>
  );
}

/** The coin's own logo and nothing of ours: for a lock Q-Lock did not make, or no lock at all. */
export const OgCoin = ({ logo, letters, size }: { logo: string | null; letters: string; size: number }) => (
  <div style={{ display: "flex", width: size, height: size, borderRadius: size * 0.22, background: "#1a1d21", overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
    {logo ? (
      // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a PNG, not a page
      <img src={logo} width={size} height={size} style={{ objectFit: "cover" }} />
    ) : (
      <div style={{ display: "flex", fontSize: size * 0.34, fontWeight: 800, color: INK }}>{letters}</div>
    )}
  </div>
);

/** Our name and mark head a card only when it is about us or about a Q-Lock. Any other card is headed by what it says. */
export async function ogImage(children: ReactNode, head: "Q-Lock" | (string & {})) {
  const ours = head === "Q-Lock";
  return new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", padding: 56, background: "#090a0c", color: INK, fontFamily: "Hanken", fontWeight: 600 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {ours && <Mark size={48} />}
            <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: -0.8 }}>{head}</div>
          </div>
          <div style={{ display: "flex", fontSize: 28, color: MUTED }}>{ours ? SITE : `Checked on ${SITE}`}</div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center" }}>{children}</div>
      </div>
    ),
    { ...OG, fonts: await fonts() },
  );
}

const Cells = ({ hex, color, width, cols }: { hex: Hex; color: string; width: number; cols: number }) => {
  const { rows, paths } = platePaths(hex, cols);
  return (
    <svg width={width} height={(width * rows) / cols} viewBox={`0 -.4 ${cols} ${rows}`}>
      {paths.map(({ d, opacity }) => (
        <path key={opacity} d={d} fill="none" stroke={color} strokeWidth=".72" opacity={opacity} />
      ))}
    </svg>
  );
};

/** Both kinds of key at one scale along the bottom of a card. No two locks share the lower strip. */
export const OgKeys = ({ hex, name }: { hex: Hex; name: string }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 24 }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <div style={{ display: "flex", color: TONE.quantum }}>{name}, 1,952 bytes</div>
      <div style={{ display: "flex", alignItems: "center", gap: 16, color: TONE.wallet }}>
        <div style={{ display: "flex" }}>A wallet key, 33 bytes</div>
        <Cells hex={WALLET_KEY} color={TONE.wallet} width={(1088 * 33) / 217} cols={33} />
      </div>
    </div>
    <Cells hex={hex} color={TONE.quantum} width={1088} cols={217} />
  </div>
);

/** A Q-Lock as a card: whose, how much, until when, and the one line a dev wants to post. */
export const OgQuantum = ({ logo, letters, symbol, contract, head, note, publicKey, permanent }: { logo: string | null; letters: string; symbol: string; contract: string; head: string; note: string; publicKey: Hex | undefined | null; permanent: boolean }) => (
  <div style={{ display: "flex", flexDirection: "column", width: "100%", gap: 24 }}>
    <div style={{ display: "flex", width: "100%", alignItems: "flex-end", gap: 48 }}>
      <OgLock logo={logo} letters={letters} kind="quantum" state="locked" size={150} />
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 20 }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: -0.8 }}>{symbol}</div>
          <div style={{ display: "flex", fontSize: 24, color: MUTED }}>{contract}</div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 128, fontWeight: 800, letterSpacing: -5, lineHeight: 1.05, color: TONE.quantum }}>{head}</div>
          <div style={{ display: "flex", fontSize: 32, lineHeight: 1.1, color: MUTED, paddingBottom: 24 }}>{note}</div>
        </div>
      </div>
    </div>
    <div style={{ display: "flex", fontSize: 48, fontWeight: 800, letterSpacing: -1.2 }}>{permanent ? "Nobody can open this. Not even the dev." : "Steal the dev's wallet. This still won't open."}</div>
    {publicKey && <OgKeys hex={publicKey} name="This lock's post-quantum key" />}
  </div>
);

/** One line in place of a proof that cannot be drawn. */
export const OgPlain = ({ title, line }: { title: string; line: string }) => (
  <div style={{ display: "flex", flexDirection: "column" }}>
    <div style={{ display: "flex", fontSize: 128, fontWeight: 800, letterSpacing: -5, lineHeight: 1 }}>{title}</div>
    <div style={{ display: "flex", fontSize: 32, color: MUTED, marginTop: 32 }}>{line}</div>
  </div>
);

/** Label and value pairs along the bottom of a card. */
export const OgFacts = ({ facts }: { facts: [string, string][] }) => (
  <div style={{ display: "flex", gap: 48, marginTop: 32 }}>
    {facts.map(([k, v]) => (
      <div key={k} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", fontSize: 24, color: MUTED }}>{k}</div>
        <div style={{ display: "flex", fontSize: 32 }}>{v}</div>
      </div>
    ))}
  </div>
);
