import { bytesToHex, hexToBytes, isHex, type Hex } from "viem";
import { publicKeys, wipe, type PublicKeys, type Seeds } from "./keys.ts";
import * as ml from "xlayer-pqc/ml-dsa";
import * as slh from "xlayer-pqc/slh-dsa";

export const KEYFILE_FORMAT = "qlock-keyfile";
export const KEYFILE_VERSION = 1;
/** OWASP floor for PBKDF2-HMAC-SHA256. Files below it are refused, files far above it are refused as a freeze. */
export const MIN_ITERATIONS = 600_000;
const MAX_ITERATIONS = 20_000_000;

/** Public keys sit in clear so a file can be matched to a lock before asking for the passphrase. */
export type KeyFile = {
  format: typeof KEYFILE_FORMAT;
  version: typeof KEYFILE_VERSION;
  publicKeys: { mlDsa65: Hex; slhDsa128s: Hex };
  kdf: { name: "PBKDF2-SHA256"; iterations: number; salt: Hex };
  cipher: { name: "AES-256-GCM"; iv: Hex };
  /** ml seed (32) then slh seed (48), AES-GCM sealed, 16 byte tag included */
  ciphertext: Hex;
};

export type KeyFileErrorCode = "malformed" | "unsupported_version" | "weak_kdf" | "wrong_passphrase_or_altered" | "public_key_mismatch";
export class KeyFileError extends Error {
  code: KeyFileErrorCode;
  constructor(code: KeyFileErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const AAD = new TextEncoder().encode(`${KEYFILE_FORMAT}/${KEYFILE_VERSION}`);
const SEEDS_LEN = ml.SEED_LEN + slh.SEED_LEN;

async function aesKey(passphrase: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function sealKeyFile(seeds: Seeds, passphrase: string): Promise<KeyFile> {
  if (!passphrase) throw new Error("a passphrase is required");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new Uint8Array(SEEDS_LEN);
  plain.set(seeds.ml, 0);
  plain.set(seeds.slh, ml.SEED_LEN);
  const key = await aesKey(passphrase, salt, MIN_ITERATIONS);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: AAD as BufferSource }, key, plain as BufferSource));
  plain.fill(0);
  const pk = publicKeys(seeds);
  return {
    format: KEYFILE_FORMAT,
    version: KEYFILE_VERSION,
    publicKeys: { mlDsa65: pk.mlDsa, slhDsa128s: pk.slhDsa },
    kdf: { name: "PBKDF2-SHA256", iterations: MIN_ITERATIONS, salt: bytesToHex(salt) },
    cipher: { name: "AES-256-GCM", iv: bytesToHex(iv) },
    ciphertext: bytesToHex(sealed),
  };
}

type Raw = {
  format?: unknown;
  version?: unknown;
  publicKeys?: { mlDsa65?: unknown; slhDsa128s?: unknown };
  kdf?: { name?: unknown; iterations?: unknown; salt?: unknown };
  cipher?: { name?: unknown; iv?: unknown };
  ciphertext?: unknown;
};

const bad = (m: string) => new KeyFileError("malformed", `not a Q-Lock key file: ${m}`);
const hexField = (v: unknown, bytes: number, name: string): Hex => {
  if (typeof v !== "string" || !isHex(v) || (v.length - 2) / 2 !== bytes) throw bad(`${name} must be ${bytes} bytes of hex`);
  return v;
};

/** Reads and checks the structure only. Public keys are returned as stored, so the file can be matched to a lock. */
export function parseKeyFile(input: string | unknown): KeyFile {
  let f: Raw;
  try {
    f = typeof input === "string" ? JSON.parse(input) : input;
  } catch {
    throw bad("not JSON");
  }
  if (!f || typeof f !== "object" || f.format !== KEYFILE_FORMAT) throw bad("wrong format tag");
  if (f.version !== KEYFILE_VERSION) throw new KeyFileError("unsupported_version", `key file version ${String(f.version)} is not supported, expected ${KEYFILE_VERSION}`);
  if (f.kdf?.name !== "PBKDF2-SHA256" || f.cipher?.name !== "AES-256-GCM") throw bad("unknown kdf or cipher");
  const it = f.kdf.iterations;
  if (typeof it !== "number") throw bad("bad iteration count");
  if (!Number.isInteger(it) || it > MAX_ITERATIONS) throw bad("bad iteration count");
  if (it < MIN_ITERATIONS) throw new KeyFileError("weak_kdf", `key file uses ${it} PBKDF2 iterations, below the ${MIN_ITERATIONS} minimum`);
  return {
    format: KEYFILE_FORMAT,
    version: KEYFILE_VERSION,
    publicKeys: {
      mlDsa65: hexField(f.publicKeys?.mlDsa65, ml.PK_LEN, "ML-DSA-65 public key").toLowerCase() as Hex,
      slhDsa128s: hexField(f.publicKeys?.slhDsa128s, slh.PK_LEN, "SLH-DSA public key").toLowerCase() as Hex,
    },
    kdf: { name: "PBKDF2-SHA256", iterations: it, salt: hexField(f.kdf.salt, 16, "salt") },
    cipher: { name: "AES-256-GCM", iv: hexField(f.cipher.iv, 12, "iv") },
    ciphertext: hexField(f.ciphertext, SEEDS_LEN + 16, "ciphertext"),
  };
}

export const filePublicKeys = (f: KeyFile): PublicKeys => ({ mlDsa: f.publicKeys.mlDsa65, slhDsa: f.publicKeys.slhDsa128s });

/** Decrypts, then rebuilds both public keys from the seeds and compares them with the ones in the file. */
export async function openKeyFile(input: string | unknown, passphrase: string): Promise<Seeds> {
  const f = parseKeyFile(input);
  const key = await aesKey(passphrase, hexToBytes(f.kdf.salt), f.kdf.iterations);
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: hexToBytes(f.cipher.iv) as BufferSource, additionalData: AAD as BufferSource }, key, hexToBytes(f.ciphertext) as BufferSource));
  } catch {
    throw new KeyFileError("wrong_passphrase_or_altered", "wrong passphrase, or the key file was altered");
  }
  const seeds: Seeds = { ml: plain.slice(0, ml.SEED_LEN), slh: plain.slice(ml.SEED_LEN) };
  plain.fill(0);
  const pk = publicKeys(seeds);
  if (pk.mlDsa !== f.publicKeys.mlDsa65 || pk.slhDsa !== f.publicKeys.slhDsa128s) {
    wipe(seeds);
    throw new KeyFileError("public_key_mismatch", "the public keys in this file do not match its seeds: the file was altered");
  }
  return seeds;
}
