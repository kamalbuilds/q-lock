import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { bytesToHex } from "viem";
import { createSeeds, publicKeys } from "../../lib/vault/keys.ts";
import { openKeyFile, sealKeyFile } from "../../lib/vault/keyfile.ts";
import { buildProof } from "../../lib/vault/proof.ts";

// Seeds are the only private material. This file proves the library never routes them to the network, the console,
// storage or the page, in its source and while it runs.

const dir = new URL("../../lib/vault/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));

test("no library source touches the network, the console, storage, the page or the URL", () => {
  const banned = /\b(console\.|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|document\.|window\.|location\b|history\.|postMessage\([^)]*,\s*["'])/;
  assert.ok(files.length >= 10);
  for (const f of files) {
    const text = readFileSync(new URL(f, dir), "utf8");
    // the signing worker talks to its parent only: postMessage(data) with no target origin
    text.split("\n").forEach((line, i) => assert.doesNotMatch(line, banned, `${f}:${i + 1}: ${line.trim()}`));
  }
});

test("running every secret-handling path makes no network call, console output or storage write", async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const trapped = ["fetch", "WebSocket", "XMLHttpRequest", "localStorage", "sessionStorage"];
  const calls: string[] = [];
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const n of trapped) {
    saved.set(n, Object.getOwnPropertyDescriptor(globalThis, n));
    Object.defineProperty(globalThis, n, { configurable: true, get: () => (calls.push(n), () => { throw new Error(n + " used"); }) });
  }
  const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
  const keep = Object.fromEntries(methods.map((m) => [m, console[m]]));
  methods.forEach((m) => (console[m] = (() => calls.push("console." + m)) as never));
  const errors: string[] = [];
  try {
    const seeds = createSeeds();
    const secret = bytesToHex(seeds.ml) + bytesToHex(seeds.slh);
    publicKeys(seeds);
    const file = await sealKeyFile(seeds, "correct horse battery staple");
    const body = JSON.stringify(file);
    assert.ok(!body.includes(bytesToHex(seeds.ml).slice(2)) && !body.includes(bytesToHex(seeds.slh).slice(2)), "seeds in the clear in the key file");
    await openKeyFile(body, "correct horse battery staple");
    for (const bad of [() => openKeyFile(body, "wrong"), () => openKeyFile(body.replace(/"ciphertext":"([0-9a-f])/, (_m, c) => `"ciphertext":"${c === "0" ? "1" : "0"}`), "correct horse battery staple"), () => openKeyFile("{}", "x")]) {
      await bad().then(() => errors.push("opened"), (e: Error) => errors.push(e.message));
    }
    await buildProof(seeds, ("0x" + "ab".repeat(32)) as `0x${string}`, { slh: true });
    assert.ok(!errors.some((m) => m.includes(secret.slice(2, 22))), "a seed appears in an error message");
    assert.ok(!errors.includes("opened"));
    assert.ok(errors.every((m) => m.length > 10), "errors must be readable sentences");
  } finally {
    methods.forEach((m) => (console[m] = keep[m] as never));
    for (const [n, d] of saved) d ? Object.defineProperty(globalThis, n, d) : delete g[n];
  }
  assert.deepEqual(calls, []);
});
