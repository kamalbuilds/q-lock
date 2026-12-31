import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex, keccak256, hexToBytes, type Hex } from "viem";
import { assertKeysFitLock, createSeeds, publicKeys } from "../../lib/vault/keys.ts";
import { KeyFileError, MIN_ITERATIONS, openKeyFile, parseKeyFile, sealKeyFile, type KeyFile } from "../../lib/vault/keyfile.ts";
import { NO_SLH } from "../../lib/vault/config.ts";

const PASS = "correct horse battery staple";
const flip = (h: Hex, at = 8): Hex => (h.slice(0, at) + (h[at] === "0" ? "1" : "0") + h.slice(at + 1)) as Hex;
const code = async (p: Promise<unknown>) => ((await p.then(() => assert.fail("did not throw"), (e: unknown) => e)) as KeyFileError).code;

test("seeds are random, keys are rebuilt from them, nothing is wiped", () => {
  const a = createSeeds();
  const b = createSeeds();
  assert.equal(a.ml.length, 32);
  assert.equal(a.slh.length, 48);
  assert.notEqual(bytesToHex(a.ml), bytesToHex(b.ml));
  const keep = bytesToHex(a.ml) + bytesToHex(a.slh);
  const pk = publicKeys(a);
  assert.equal((pk.mlDsa.length - 2) / 2, 1952);
  assert.equal((pk.slhDsa.length - 2) / 2, 32);
  assert.deepEqual(publicKeys(a), pk);
  assert.notDeepEqual(publicKeys(b), pk);
  assert.equal(bytesToHex(a.ml) + bytesToHex(a.slh), keep);
});

test("key file round trip, public keys in clear, seeds not", async () => {
  const seeds = createSeeds();
  const file = await sealKeyFile(seeds, PASS);
  const text = JSON.stringify(file);
  const pk = publicKeys(seeds);
  assert.equal(file.version, 1);
  assert.equal(file.kdf.name, "PBKDF2-SHA256");
  assert.ok(file.kdf.iterations >= 600_000);
  assert.equal(file.cipher.name, "AES-256-GCM");
  assert.equal(file.publicKeys.mlDsa65, pk.mlDsa);
  assert.equal(file.publicKeys.slhDsa128s, pk.slhDsa);
  assert.ok(!text.includes(bytesToHex(seeds.ml).slice(2)) && !text.includes(bytesToHex(seeds.slh).slice(2)), "a seed is in the file in clear");
  const back = await openKeyFile(text, PASS);
  assert.deepEqual(back, seeds);
  assert.deepEqual(parseKeyFile(text), file);
  // a second seal of the same seeds shares no salt, iv or ciphertext
  const again = await sealKeyFile(seeds, PASS);
  assert.notEqual(again.kdf.salt, file.kdf.salt);
  assert.notEqual(again.cipher.iv, file.cipher.iv);
  assert.notEqual(again.ciphertext, file.ciphertext);
});

test("wrong passphrase gives a clear error and no seeds", async () => {
  const file = await sealKeyFile(createSeeds(), PASS);
  const err = await openKeyFile(file, PASS + "x").then(() => assert.fail("opened"), (e: KeyFileError) => e);
  assert.equal(err.code, "wrong_passphrase_or_altered");
  assert.match(err.message, /wrong passphrase, or the key file was altered/);
  assert.equal(await code(openKeyFile(file, "")), "wrong_passphrase_or_altered");
  await assert.rejects(sealKeyFile(createSeeds(), ""), /passphrase is required/);
});

test("passphrases are compared after Unicode normalisation", async () => {
  const file = await sealKeyFile(createSeeds(), "caf\u00e9 au lait 2026");
  await openKeyFile(file, "cafe\u0301 au lait 2026");
});

test("an altered file is refused, each field", async () => {
  const seeds = createSeeds();
  const file = await sealKeyFile(seeds, PASS);
  const edit = (f: (k: KeyFile) => void) => {
    const k = structuredClone(file);
    f(k);
    return k;
  };
  assert.equal(await code(openKeyFile(edit((k) => (k.ciphertext = flip(k.ciphertext))), PASS)), "wrong_passphrase_or_altered");
  assert.equal(await code(openKeyFile(edit((k) => (k.ciphertext = flip(k.ciphertext, k.ciphertext.length - 2))), PASS)), "wrong_passphrase_or_altered", "tag byte");
  assert.equal(await code(openKeyFile(edit((k) => (k.cipher.iv = flip(k.cipher.iv))), PASS)), "wrong_passphrase_or_altered");
  assert.equal(await code(openKeyFile(edit((k) => (k.kdf.salt = flip(k.kdf.salt))), PASS)), "wrong_passphrase_or_altered");
  assert.equal(await code(openKeyFile(edit((k) => (k.kdf.iterations = MIN_ITERATIONS + 1)), PASS)), "wrong_passphrase_or_altered");
  // right passphrase, swapped public key: the seeds no longer derive it
  const other = publicKeys(createSeeds());
  assert.equal(await code(openKeyFile(edit((k) => (k.publicKeys.mlDsa65 = other.mlDsa)), PASS)), "public_key_mismatch");
  assert.equal(await code(openKeyFile(edit((k) => (k.publicKeys.slhDsa128s = other.slhDsa)), PASS)), "public_key_mismatch");
  assert.equal(await code(openKeyFile(edit((k) => (k.publicKeys.slhDsa128s = flip(k.publicKeys.slhDsa128s, 4))), PASS)), "public_key_mismatch");
});

test("a malformed, downgraded or foreign file is refused before any key work", async () => {
  const file = await sealKeyFile(createSeeds(), PASS);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the test corrupts arbitrary fields on purpose
  const edit = (f: (k: any) => void) => {
    const k = structuredClone(file);
    f(k);
    return k;
  };
  assert.equal(await code(openKeyFile("{not json", PASS)), "malformed");
  assert.equal(await code(openKeyFile(null, PASS)), "malformed");
  assert.equal(await code(openKeyFile(edit((k) => (k.format = "other")), PASS)), "malformed");
  assert.equal(await code(openKeyFile(edit((k) => (k.version = 2)), PASS)), "unsupported_version");
  assert.equal(await code(openKeyFile(edit((k) => (k.kdf.iterations = 1000)), PASS)), "weak_kdf");
  assert.equal(await code(openKeyFile(edit((k) => (k.kdf.iterations = 10 ** 12)), PASS)), "malformed");
  assert.equal(await code(openKeyFile(edit((k) => (k.kdf.iterations = "600000")), PASS)), "malformed");
  assert.equal(await code(openKeyFile(edit((k) => (k.cipher.name = "AES-128-CBC")), PASS)), "malformed");
  assert.equal(await code(openKeyFile(edit((k) => (k.publicKeys.mlDsa65 = "0x1234")), PASS)), "malformed");
  assert.equal(await code(openKeyFile(edit((k) => delete k.ciphertext), PASS)), "malformed");
});

test("a key file is matched to a lock by its public keys", () => {
  const keys = publicKeys(createSeeds());
  const stranger = publicKeys(createSeeds());
  const dualLock = { mlDsaPkHash: keccak256(keys.mlDsa), slhDsaPk: keys.slhDsa };
  assert.deepEqual(assertKeysFitLock(keys, dualLock), { dual: true });
  assert.deepEqual(assertKeysFitLock(keys, { ...dualLock, slhDsaPk: NO_SLH }), { dual: false });
  assert.throws(() => assertKeysFitLock(stranger, dualLock), /not the one that created this lock/);
  assert.throws(() => assertKeysFitLock({ ...keys, slhDsa: stranger.slhDsa }, dualLock), /different SLH-DSA key/);
  assert.equal(hexToBytes(keys.mlDsa).length, 1952);
});
