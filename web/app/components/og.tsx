import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReactNode } from "react";
import { ImageResponse } from "next/og";
import { readLogo } from "@/lib/market";
import type { Address, Hex } from "viem";
import type { LockState } from "./proof";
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

export async function ogImage(children: ReactNode, foot: string) {
  return new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", padding: 56, background: "#090a0c", color: INK, fontFamily: "Hanken", fontWeight: 600 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Mark size={48} />
            <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: -0.8 }}>Q-Lock</div>
          </div>
          <div style={{ display: "flex", fontSize: 28, color: MUTED }}>{foot}</div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center" }}>{children}</div>
      </div>
    ),
    { ...OG, fonts: await fonts() },
  );
}

/** The lock's public key along the bottom edge, every byte of it. No two cards share this strip. */
export function OgKey({ hex }: { hex: Hex }) {
  const { rows, paths } = platePaths(hex, 217);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: -0.8 }}>{"Steal the dev's wallet. This still won't open."}</div>
    <svg width={1088} height={(1088 * rows) / 217} viewBox={`0 -.4 217 ${rows}`}>
      {paths.map(({ d, opacity }) => (
        <path key={opacity} d={d} fill="none" stroke={TONE.quantum} strokeWidth=".72" opacity={opacity} />
      ))}
    </svg>
    </div>
  );
}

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
