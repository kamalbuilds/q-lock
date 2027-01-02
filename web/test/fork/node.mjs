// node test/fork/node.mjs [port]   (run `forge build` in the repo root first)
//
// A local copy of X Layer to walk the whole app on: anvil forked from mainnet, the vault deployed on the copy, and an RPC in
// front of it. Anvil does not have X Layer's two signature precompiles, so the RPC asks the live mainnet precompile about every
// signature on its way to the vault and hands the answer to the copy. Nothing here is accepted that mainnet would refuse.
// Prints the environment to start the app with. Only ever writes to the local copy.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { decodeFunctionData, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, getAddress, keccak256, pad, parseAbi, toHex } from "viem";

const PORT = Number(process.argv[2] ?? 8591);
const ANVIL = `http://127.0.0.1:${PORT + 1}`;
const MAINNET = process.env.XLAYER_RPC_URL || "https://xlayerrpc.okx.com";
const ML = "0x786c617965720000000000000000000000000100";
const SLH = "0x786c617965720000000000000000000000000101";
/** returns storage[keccak256(calldata)] */
const LOOKUP = "0x365f5f37365f20545f5260205ff3";
/** A coin that has a real PinkLock lock, and how much of it the test wallet is given on the copy. */
const IMOK = "0xaCfC9277254f63Ede9C6Bb0521B20121C8654665";
const DEALT = 50_000_000n * 10n ** 18n;
/** Uniswap's two position managers, the same as in lib/vault/config.ts. */
const V3 = "0x315e413A11AB0df498eF83873012430ca36638Ae";
const V4 = "0xcf1eafc6928dc385a342e7c6491d371d2871458b";
/** nobody's wallet: the last 20 bytes of keccak256("qlock fork test wallet") */
const WALLET = getAddress(`0x${keccak256(toHex("qlock fork test wallet")).slice(26)}`);

/** The repo root, or another checkout whose vault the app should be walked against. */
const ROOT = process.env.QLOCK_ROOT ?? fileURLToPath(new URL("../../../", import.meta.url));
const artifact = (p) => JSON.parse(readFileSync(`${ROOT}/out/${p}`, "utf8"));
const VAULT = artifact("PQLockVault.sol/PQLockVault.json");
const TAX = artifact("PQLockVault.t.sol/TaxToken.json");

// the public RPC refuses bursts, so mainnet is asked by at most six at a time and again when it declines
let free = 6;
const waiting = [];
async function ask(url, method, params) {
  if (url === MAINNET && free-- <= 0) await new Promise((go) => waiting.push(go));
  try {
    for (let i = 0; ; i++) {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      const j = await r.json().catch(() => null);
      // a refusal for asking too often can come without an error field, and must not pass for an empty answer
      if (j && ("result" in j || (j.error && !(url === MAINNET && /limit|too many/i.test(j.error.message ?? ""))))) return j;
      if (i === 5) throw new Error(`${method}: no answer, HTTP ${r.status}`);
      await new Promise((go) => setTimeout(go, 400 * 2 ** i));
    }
  } finally {
    if (url === MAINNET) {
      free++;
      waiting.shift()?.();
    }
  }
}
async function must(method, params, url = ANVIL) {
  const j = await ask(url, method, params);
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

const anvil = spawn("anvil", ["--fork-url", MAINNET, "--port", String(PORT + 1), "--chain-id", "196", "--compute-units-per-second", "100", "--silent"], { stdio: "inherit" });
const stop = () => (anvil.kill(), process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", () => anvil.kill());
for (let i = 0; ; i++) {
  if (i > 120) throw new Error("anvil did not start");
  if (await ask(ANVIL, "eth_chainId", []).then((j) => j.result === "0xc4", () => false)) break;
  await new Promise((r) => setTimeout(r, 500));
}
const forkedAt = BigInt(await must("eth_blockNumber", []));

const who = WALLET;
await must("anvil_setBalance", [who, toHex(10n ** 19n)]);
await must("anvil_impersonateAccount", [who]);
for (const a of [ML, SLH]) await must("anvil_setCode", [a, LOOKUP]);

async function deploy(art, from, args = "") {
  const hash = await must("eth_sendTransaction", [{ from, data: art.bytecode.object + args, gas: toHex(6_000_000) }]);
  let r = null;
  for (let i = 0; !r && i < 100; i++) {
    await new Promise((done) => setTimeout(done, 200));
    r = await must("eth_getTransactionReceipt", [hash]);
  }
  if (r?.status !== "0x1") throw new Error("deployment failed");
  return getAddress(r.contractAddress);
}
// the vault's admin is another account, so locks made by the test wallet are not labelled as the team's own
const admin = getAddress("0x00000000000000000000000000000000000ad111");
await must("anvil_setBalance", [admin, toHex(10n ** 18n)]);
await must("anvil_impersonateAccount", [admin]);
const vault = await deploy(VAULT, admin, pad(admin).slice(2));
const tax = await deploy(TAX, who);
await must("anvil_dealERC20", [who, IMOK, toHex(DEALT)]);

// the newest open position of each Uniswap, moved from its owner to the test wallet on the copy
const nftAbi = parseAbi([
  "function totalSupply() view returns (uint256)",
  "function tokenByIndex(uint256) view returns (uint256)",
  "function nextTokenId() view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function positions(uint256) view returns (uint96, address, address, address, uint24, int24, int24, uint128, uint256, uint256, uint128, uint128)",
  "function getPositionLiquidity(uint256) view returns (uint128)",
  "function transferFrom(address, address, uint256)",
]);
async function read(to, functionName, args = []) {
  return decodeFunctionResult({ abi: nftAbi, functionName, data: await must("eth_call", [{ to, data: encodeFunctionData({ abi: nftAbi, functionName, args }) }, "latest"]) });
}
async function give(manager, id, liquidity) {
  for (let back = 1n; back < 60n; back++) {
    const tokenId = await id(back);
    const owner = await read(manager, "ownerOf", [tokenId]).catch(() => null); // burned
    if (!owner || !(await liquidity(tokenId))) continue;
    await must("anvil_setBalance", [owner, toHex(10n ** 18n)]);
    await must("anvil_impersonateAccount", [owner]);
    await must("eth_sendTransaction", [{ from: owner, to: manager, data: encodeFunctionData({ abi: nftAbi, functionName: "transferFrom", args: [owner, who, tokenId] }) }]);
    for (let i = 0; (await read(manager, "ownerOf", [tokenId])) !== who; i++) {
      if (i === 50) throw new Error(`position ${tokenId} did not move`);
      await new Promise((done) => setTimeout(done, 200));
    }
    return tokenId;
  }
  throw new Error("no open position found");
}
const v3Count = await read(V3, "totalSupply");
const v3 = await give(V3, (back) => read(V3, "tokenByIndex", [v3Count - back]), async (id) => (await read(V3, "positions", [id]))[7] > 0n);
const v4Next = await read(V4, "nextTokenId");
const v4 = await give(V4, async (back) => v4Next - back, async (id) => (await read(V4, "getPositionLiquidity", [id])) > 0n);

const proofAbi = parseAbi([
  "struct Proof { bytes mlDsaPk; bytes mlDsaSig; bytes32 slhDsaPk; bytes slhDsaSig; }",
  "function lock(address token, uint256 amount, uint64 unlockTime, uint64 deadline, Proof proof) payable returns (uint256 id)",
  "function extend(uint256 id, uint64 newUnlockTime, uint64 deadline, Proof proof)",
  "function unlock(uint256 id, address to, uint256 amount, uint64 deadline, Proof proof)",
  "function lockDigest(address creator, address token, uint256 amount, uint64 unlockTime, bytes32 mlDsaPkHash, bytes32 slhDsaPk, uint64 deadline) view returns (bytes32)",
  "function extendDigest(uint256 id, uint64 newUnlockTime, uint64 deadline) view returns (bytes32)",
  "function unlockDigest(uint256 id, address to, uint256 amount, uint64 deadline) view returns (bytes32)",
]);

/** Asks mainnet about the signatures in a call to the vault and stores the two answers on the copy. */
async function settle(tx) {
  const data = tx.data ?? tx.input;
  let call;
  try {
    call = decodeFunctionData({ abi: proofAbi, data });
  } catch {
    return; // not a call that carries a signature
  }
  const a = call.args;
  const proof = a[a.length - 1];
  const view = { lock: () => ["lockDigest", [tx.from, a[0], a[1], a[2], keccak256(proof.mlDsaPk), proof.slhDsaPk, a[3]]], extend: () => ["extendDigest", [a[0], a[1], a[2]]], unlock: () => ["unlockDigest", [a[0], a[1], a[2], a[3]]] }[call.functionName];
  if (!view) return;
  const [functionName, args] = view();
  const digest = await must("eth_call", [{ to: vault, data: encodeFunctionData({ abi: proofAbi, functionName, args }) }, "latest"]);
  const inputs = [
    [ML, `0x${[proof.mlDsaPk, proof.mlDsaSig, digest].map((h) => h.slice(2)).join("")}`],
    [SLH, `0x${[proof.slhDsaPk, digest, proof.slhDsaSig].map((h) => h.slice(2)).join("")}`],
  ];
  for (const [to, input] of inputs) {
    const result = await must("eth_call", [{ to, data: input }, "latest"], MAINNET);
    const answer = result.length === 66 ? result : encodeAbiParameters([{ type: "uint256" }], [0n]);
    await must("anvil_setStorageAt", [to, keccak256(input), answer]);
    console.log(`${call.functionName}: mainnet ${to === ML ? "ML-DSA-65" : "SLH-DSA"} precompile says ${BigInt(answer) === 1n ? "valid" : "INVALID"}`);
  }
}

const local = [vault, tax, who, V3, V4].map((a) => a.slice(2).toLowerCase());
const WRITES = /^(eth_sendTransaction|eth_estimateGas|eth_call)$/;
async function answer(q) {
  const { id, method } = q ?? {};
  const params = q?.params ?? [];
  const tx = params[0];
  try {
    // what was true before the copy was made is mainnet's to answer
    const before = (b) => typeof b === "string" && /^0x/.test(b) && BigInt(b) < forkedAt;
    if ((method === "eth_getCode" && before(params[1])) || (method === "eth_getLogs" && before(tx?.toBlock))) return { ...(await ask(MAINNET, method, params)), id };
    if (WRITES.test(method) && tx?.to) {
      const to = tx.to.toLowerCase();
      const data = (tx.data ?? tx.input ?? "").toLowerCase();
      // anything that does not touch the copy's own state is read from mainnet, which is much faster than through the fork
      if (method === "eth_call" && (to === ML || to === SLH || !local.some((a) => to.includes(a) || data.includes(a)))) {
        // at the block the copy was made from: "latest" would mix today's prices into yesterday's copy
        const at = before(params[1]) ? params[1] : toHex(forkedAt);
        return { ...(await ask(MAINNET, method, [tx, at, ...params.slice(2)])), id };
      }
      if (to === vault.toLowerCase()) await settle(tx);
    }
    const reply = await ask(ANVIL, method, params);
    // a contract made on the copy is unknown to mainnet
    const made = method === "eth_getTransactionReceipt" && reply.result?.contractAddress?.slice(2).toLowerCase();
    if (made && !local.includes(made)) local.push(made);
    return { ...reply, id };
  } catch (e) {
    return { jsonrpc: "2.0", id, error: { code: -32000, message: String(e.message ?? e) } };
  }
}

createServer((req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "*");
  if (req.method !== "POST") return res.end();
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", async () => {
    let q;
    try {
      q = JSON.parse(body);
    } catch {
      return res.end();
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(Array.isArray(q) ? await Promise.all(q.map(answer)) : await answer(q)));
  });
}).listen(PORT, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`copy of X Layer from block ${forkedAt}, tax token ${tax}, wallet ${who}, V3 position ${v3}, V4 position ${v4}\n\nXLAYER_RPC_URL=${url} NEXT_PUBLIC_XLAYER_RPC=${url} NEXT_PUBLIC_VAULT_ADDRESS=${vault} npx next dev`);
});
