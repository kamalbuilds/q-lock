import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, encodeFunctionData, getAddress, toFunctionSelector, type Abi, type AbiFunction, type AbiItem } from "viem";
import { ALICE, BOB, clientWith, NFT, TOKEN, VAULT, VAULT_ART } from "./harness.ts";
import { erc721Abi, vaultAbi } from "../../lib/vault/abi.ts";
import { NFT_MANAGERS, NftNotAllowedError, VaultConfigError, vaultAddress } from "../../lib/vault/config.ts";
import { approveErc20Call, approveNftCall, extendCall, lockCall, unlockCall } from "../../lib/vault/calls.ts";
import type { Proof } from "../../lib/vault/proof.ts";

const artifactAbi = VAULT_ART.abi as (AbiItem & { internalType?: string })[];
const strip = (x: unknown): unknown =>
  Array.isArray(x) ? x.map(strip) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== "internalType" && !(k === "name" && v === "") && !((k === "anonymous" || k === "indexed") && v === false)).map(([k, v]) => [k, strip(v)])) : x;

test("every function, event and error the app uses is the compiled contract's, field for field", () => {
  for (const item of vaultAbi as readonly AbiItem[]) {
    const real = artifactAbi.find((a) => a.type === item.type && "name" in a && "name" in item && a.name === item.name);
    assert.ok(real, `${item.type} ${"name" in item ? item.name : ""} is not in out/PQLockVault.json`);
    assert.deepEqual(strip(item), strip(real), `${"name" in item ? item.name : item.type} differs from the artifact`);
  }
  // the contract's own selectors, from forge
  for (const [sig, sel] of Object.entries(VAULT_ART.methodIdentifiers as Record<string, string>)) {
    const mine = (vaultAbi as readonly AbiItem[]).find((a): a is AbiFunction => a.type === "function" && sig.startsWith(a.name + "("));
    if (mine) assert.equal(toFunctionSelector(mine), "0x" + sel);
  }
});

const proof: Proof = { mlDsaPk: "0x" + "11".repeat(1952), mlDsaSig: "0x" + "22".repeat(3309), slhDsaPk: "0x" + "33".repeat(32), slhDsaSig: "0x" + "44".repeat(7856) } as Proof;

test("call builders encode to what the contract decodes, with the fee as value", () => {
  const roundtrip = (c: { abi: Abi | readonly unknown[]; functionName: string; args: readonly unknown[] }) => {
    const data = encodeFunctionData(c as never);
    const back = decodeFunctionData({ abi: VAULT_ART.abi, data });
    assert.equal(back.functionName, c.functionName);
    return back.args as readonly unknown[];
  };
  const lock = lockCall({ vault: VAULT, token: TOKEN, amount: 5n, unlockTime: 1_900_000_000n, deadline: 9n, proof, fee: 7n });
  assert.equal(lock.address, VAULT);
  assert.equal(lock.value, 7n);
  assert.deepEqual(roundtrip(lock), [TOKEN, 5n, 1_900_000_000n, 9n, proof]);
  const ext = extendCall({ vault: VAULT, id: 3n, newUnlockTime: 1_950_000_000n, deadline: 9n, proof });
  assert.deepEqual(roundtrip(ext), [3n, 1_950_000_000n, 9n, proof]);
  const unl = unlockCall({ vault: VAULT, id: 3n, to: BOB, amount: 2n, deadline: 9n, proof });
  assert.deepEqual(roundtrip(unl), [3n, BOB, 2n, 9n, proof]);
  assert.deepEqual(approveErc20Call({ vault: VAULT, token: TOKEN, amount: 9n }).args, [VAULT, 9n]);
});

test("a token whose approve returns nothing can be approved, and so can one that returns true", async () => {
  const call = approveErc20Call({ vault: VAULT, token: TOKEN, amount: 9n });
  // STOP: succeeds and returns no data, like USDT on Ethereum
  for (const code of ["0x00", "0x600160005260206000f3"] as const) await assert.doesNotReject(clientWith({ [TOKEN]: { code } }).simulateContract({ account: ALICE, ...call }), code);
  await assert.rejects(clientWith({ [TOKEN]: { code: "0x60006000fd" } }).simulateContract({ account: ALICE, ...call }));
});

test("NFT approvals are for one position, and only the Uniswap V3 and V4 managers", () => {
  for (const token of [NFT_MANAGERS.uniswapV3, NFT_MANAGERS.uniswapV4]) {
    const c = approveNftCall({ vault: VAULT, token, tokenId: 77n });
    assert.deepEqual([c.address, c.functionName, c.args, c.abi], [token, "approve", [VAULT, 77n], erc721Abi]);
  }
  assert.throws(() => approveNftCall({ vault: VAULT, token: NFT, tokenId: 1n }), NftNotAllowedError);
  assert.throws(() => approveNftCall({ vault: VAULT, token: ALICE, tokenId: 1n }), NftNotAllowedError);
  // case does not matter
  assert.doesNotThrow(() => approveNftCall({ vault: VAULT, token: NFT_MANAGERS.uniswapV3.toLowerCase() as `0x${string}`, tokenId: 1n }));
});

test("the vault address comes from NEXT_PUBLIC_VAULT_ADDRESS and fails clearly without it", () => {
  const was = process.env.NEXT_PUBLIC_VAULT_ADDRESS;
  try {
    delete process.env.NEXT_PUBLIC_VAULT_ADDRESS;
    assert.throws(() => vaultAddress(), (e) => e instanceof VaultConfigError && /NEXT_PUBLIC_VAULT_ADDRESS is not set/.test(e.message));
    assert.throws(() => lockCall({ token: TOKEN, amount: 1n, unlockTime: 1n, deadline: 9n, proof, fee: 0n }), VaultConfigError);
    process.env.NEXT_PUBLIC_VAULT_ADDRESS = "0x1234";
    assert.throws(() => vaultAddress(), VaultConfigError);
    process.env.NEXT_PUBLIC_VAULT_ADDRESS = "0x" + "0".repeat(40);
    assert.throws(() => vaultAddress(), VaultConfigError);
    process.env.NEXT_PUBLIC_VAULT_ADDRESS = VAULT.toLowerCase();
    assert.equal(vaultAddress(), getAddress(VAULT));
    assert.equal(unlockCall({ id: 0n, to: BOB, amount: 1n, deadline: 9n, proof }).address, VAULT);
  } finally {
    if (was === undefined) delete process.env.NEXT_PUBLIC_VAULT_ADDRESS;
    else process.env.NEXT_PUBLIC_VAULT_ADDRESS = was;
  }
});
