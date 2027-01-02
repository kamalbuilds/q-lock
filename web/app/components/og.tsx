import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReactNode } from "react";
import { ImageResponse } from "next/og";
import { readLogo } from "@/lib/market";
import type { Address, Hex } from "viem";
import { fmtPercent } from "./format";
import { isLoose, type LockState } from "./proof";
import { WALLET_KEY } from "./key-compare";
import { platePaths } from "./key-plate";
import { Mark } from "./padlock";
import { bodyFill, LOOSE, SHACKLE, SWING, TONE, type LockKind, type Parts } from "./token-icon";

export const OG = { width: 1200, height: 630 };
export const INK = "#f4f5f6";
export const MUTED = "#a3aab2";
export const WARN = "#ffb729";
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
  const l = (await readLogo(address)) ?? (await new Promise((done) => setTimeout(done, 800)).then(() => readLogo(address)));
  return l && l.type !== "image/webp" ? `data:${l.type};base64,${Buffer.from(l.bytes).toString("base64")}` : null;
}

export function OgLock({ logo, letters, kind, state, size, parts }: { logo: string | null; letters: string; kind: LockKind; state: LockState; size: number; parts?: Parts }) {
  const tone = TONE[kind];
  return (
    <div style={{ display: "flex", position: "relative", width: size, height: size * 1.5 }}>
      <svg width={size * 1.4} height={size * 1.1} viewBox="-20 -10 140 110" style={{ position: "absolute", top: -size * 0.1, left: -size * 0.2 }}>
        <g transform={`rotate(${SWING[state]} 24 52)`}>
          <path d={SHACKLE} fill="none" stroke={tone} strokeWidth="11" strokeLinecap="round" strokeDasharray={state === "unavailable" ? "2 17" : undefined} />
        </g>
      </svg>
      <div style={{ display: "flex", position: "absolute", bottom: 0, left: 0, width: size, height: size, borderRadius: size * 0.22, padding: 9, background: bodyFill(kind, parts) }}>
        <div style={{ display: "flex", flex: 1, borderRadius: size * 0.17, background: "#1a1d21", overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a PNG, not a page
          <img src={logo} width={size - 18} height={size - 18} style={{ objectFit: "cover", borderRadius: size * 0.18 }} />
        ) : (
          <div style={{ display: "flex", fontSize: size * 0.34, fontWeight: 800, color: INK }}>{letters}</div>
        )}
        </div>
      </div>
    </div>
  );
}

/** Every card carries our mark and name as the checker. The padlock and the words say whose lock it is. */
export async function ogImage(children: ReactNode, checked?: string) {
  return new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", padding: 56, background: "#090a0c", color: INK, fontFamily: "Hanken", fontWeight: 600 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Mark size={48} />
            <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: -0.8 }}>Q-Lock</div>
            <div style={{ display: "flex", fontSize: 24, color: MUTED, marginLeft: 8, marginTop: 10 }}>{SITE}</div>
          </div>
          {checked && <div style={{ display: "flex", fontSize: 28, color: MUTED }}>{checked}</div>}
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

/** Both kinds of key at one scale along the bottom of a card, each with what it is expected to survive: size alone proves nothing. No two locks share the lower strip. */
export const OgKeys = ({ hex, name }: { hex: Hex; name: string }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 22, lineHeight: 1.2 }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: TONE.wallet }}>
      <div style={{ display: "flex" }}>Wallet key: quantum computers are expected to break it</div>
      <Cells hex={WALLET_KEY} color={TONE.wallet} width={(1088 * 33) / 217} cols={33} />
    </div>
    <div style={{ display: "flex", color: TONE.quantum }}>{name}, ML-DSA-65: designed to hold</div>
    <Cells hex={hex} color={TONE.quantum} width={1088} cols={217} />
  </div>
);

export type Figure = { n: string; label: string; sub?: string; color: string };

/** Shares side by side, all at one size, each with what it is under it. */
export const OgFigures = ({ figures, tight = false }: { figures: Figure[]; /** a key is drawn under them */ tight?: boolean }) => {
  const size = tight ? 84 : figures.length > 2 ? 96 : 128;
  return (
    <div style={{ display: "flex", gap: figures.length > 2 ? 48 : 64 }}>
      {figures.map((f) => (
        <div key={f.label} style={{ display: "flex", flexDirection: "column", color: f.color }}>
          <div style={{ display: "flex", fontSize: size, fontWeight: 800, letterSpacing: -size / 25, lineHeight: 1.05 }}>{f.n}</div>
          <div style={{ display: "flex", fontSize: 28, lineHeight: 1.2 }}>{f.label}</div>
          {f.sub && <div style={{ display: "flex", fontSize: 24, lineHeight: 1.2, color: MUTED }}>{f.sub}</div>}
        </div>
      ))}
    </div>
  );
};

/** Total supply, cut the way the page cuts it, and in words what the dark rest is: nobody has looked into those wallets. */
export const OgBar = ({ quantum, wallet, free, rest = "in all other wallets and pools" }: { quantum: number; wallet: number; free: number; rest?: string }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
    <div style={{ display: "flex", width: 1088, height: 16, borderRadius: 4, overflow: "hidden", background: "#2b3138" }}>
      {[
        [quantum, TONE.quantum],
        [wallet, TONE.wallet],
        [free, isLoose(free) ? LOOSE : TONE.none],
      ].map(([n, color], i) => (
        <div key={i} style={{ display: "flex", height: 16, width: `${Number(n) >= 0.01 ? Math.max(Number(n), 1) : 0}%`, background: String(color) }} />
      ))}
    </div>
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 24, lineHeight: 1.2, color: MUTED }}>
      <div style={{ display: "flex" }}>Other wallets are not checked.</div>
      <div style={{ display: "flex" }}>{fmtPercent(Math.max(0, 100 - quantum - wallet - free))} {rest}</div>
    </div>
  </div>
);

/** A coin's card: the coin in its padlock, its name, then what is beside it and what is under both. */
export const OgProof = ({ logo, letters, symbol, contract, kind, state, parts, tight = false, beside, children }: { logo: string | null; letters: string; symbol: string; contract: string; kind: LockKind; state: LockState; parts?: Parts; /** a key is drawn under it, so everything above gives way */ tight?: boolean; beside: ReactNode; children?: ReactNode }) => (
  <div style={{ display: "flex", flexDirection: "column", width: "100%", gap: tight ? 12 : 16, paddingTop: tight ? 12 : 24 }}>
    <div style={{ display: "flex", width: "100%", alignItems: "flex-end", gap: 48 }}>
      <OgLock logo={logo} letters={letters} kind={kind} state={state} size={tight ? 126 : 150} parts={parts} />
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 20 }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: -0.8, lineHeight: 1.1 }}>{symbol}</div>
          <div style={{ display: "flex", fontSize: 24, color: MUTED }}>{contract}</div>
        </div>
        {beside}
      </div>
    </div>
    {children}
  </div>
);

/** What a thief gets, and whether the lock is a promise by the wallet that launched the coin. launched is null when that was not read. */
export const OgClaim = ({ permanent, launched, mixed = false }: { permanent: boolean; launched: boolean | null; mixed?: boolean }) => (
  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
    {!mixed && <div style={{ display: "flex", fontSize: launched === false ? 29 : 40, fontWeight: 800, letterSpacing: -0.6 }}>{permanent ? (launched === false ? "Nobody can open this, ever." : "Nobody can open this. Not even the wallet that locked it.") : launched ? "Steal the dev's wallet. This still won't open." : "Steal the wallet that locked it. This still won't open."}</div>}
    {launched === false && <div style={{ display: "flex", fontSize: mixed ? 28 : 22, color: WARN }}>{mixed ? "The Q-Lock share was not locked by the launch wallet." : "Not locked by the launch wallet."}</div>}
  </div>
);

/** One line in place of a proof that cannot be drawn. */
export const OgPlain = ({ title, line }: { title: string; line: string }) => (
  <div style={{ display: "flex", flexDirection: "column" }}>
    <div style={{ display: "flex", fontSize: 128, fontWeight: 800, letterSpacing: -5, lineHeight: 1 }}>{title}</div>
    <div style={{ display: "flex", fontSize: 32, color: MUTED, marginTop: 32 }}>{line}</div>
  </div>
);
