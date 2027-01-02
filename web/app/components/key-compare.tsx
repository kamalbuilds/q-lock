import { bytesToHex, type Hex } from "viem";
import { keygenFromSeed } from "xlayer-pqc/ml-dsa";
import { bytesOf, KeyPlate } from "./key-plate";

/** A wallet's public key is 33 bytes. This is the best known one: the curve's own base point, the key of secret number 1. */
export const WALLET_KEY: Hex = "0x0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
/** Stands in where there is no lock to read one from: a real ML-DSA-65 key, made from the seed 0, 1, 2 to 31. */
export const SAMPLE_KEY: Hex = bytesToHex(keygenFromSeed(Uint8Array.from({ length: 32 }, (_, i) => i)).publicKey);

const Line = ({ name, hex, tone, cols }: { name: string; hex: Hex; tone: "quantum" | "wallet"; cols?: number }) => (
  <div>
    <p className="mb-2 flex justify-between gap-4 text-sm leading-5">
      <span className={`font-semibold ${tone === "quantum" ? "text-ice" : "text-steel"}`}>{name}</span>
      <span className="text-ink-2">{bytesOf(hex)} bytes</span>
    </p>
    <KeyPlate hex={hex} tone={tone} cols={cols} label={`${name}, ${bytesOf(hex)} bytes drawn as one cell each`} />
  </div>
);

/** The two kinds of public key at one scale. A plate means nothing by itself, so it is only ever shown next to a wallet's. */
export const KeyCompare = ({ publicKey, name = "Q-Lock key", cols }: { publicKey?: Hex; name?: string; cols?: number }) => (
  <div className="grid gap-4">
    <Line name="Wallet key" hex={WALLET_KEY} tone="wallet" cols={cols} />
    <Line name={name} hex={publicKey ?? SAMPLE_KEY} tone="quantum" cols={cols} />
    <p className="text-sm leading-5 text-ink-2">Quantum computers are expected to break the first kind. The second kind, ML-DSA-65, was designed to hold against them.</p>
  </div>
);
