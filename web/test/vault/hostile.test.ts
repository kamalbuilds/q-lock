import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, custom, erc20Abi, getAddress, type Address, type Hex } from "viem";
import { xLayer } from "viem/chains";
import { ALICE, clientWith, erc20State, NFT, nftState, seedVault, TOKEN, VAULT } from "./harness.ts";
import { answered, askEach, unanswered } from "../../lib/rpc.ts";
import { readAllLocks, readTokenLocks, wasReleased, type LockInfo } from "../../lib/vault/read.ts";

// Hostile contracts run on X Layer itself through eth_call state overrides: one loops until the gas is gone, one returns 4 MB.
const LOOPS: Hex = "0x5b600056";
const HUGE: Hex = "0x624000006000f3";
const bad = [LOOPS, HUGE, LOOPS, LOOPS].map((code, i) => ({ code, address: getAddress(`0x${(0xfb000 + i).toString(16).padStart(40, "0")}`) }));
const hostile = Object.fromEntries(bad.map((b) => [b.address, { code: b.code }])) as Record<Address, { code: Hex }>;

test("hostile tokens in the vault do not hide anyone else's lock", async () => {
  const mine = [
    { token: TOKEN, unlockTime: 1_900_000_000n, creator: ALICE, amount: 100n },
    { token: NFT, unlockTime: 1_900_000_000n, creator: ALICE, amount: 7n, isNFT: true },
  ];
  const theirs = bad.map((b, i) => ({ token: b.address, unlockTime: 1_900_000_000n, creator: ALICE, amount: BigInt(i + 1), isNFT: true }));
  const client = clientWith({ [VAULT]: seedVault([mine[0], ...theirs, mine[1]]), [TOKEN]: erc20State([[VAULT, 100n]]), [NFT]: nftState([[7n, VAULT]]), ...hostile });
  const { locks } = await readAllLocks(client, { vault: VAULT });
  assert.equal(locks.length, 6);
  assert.deepEqual(locks.filter((l) => l.counted).map((l) => Number(l.id)), [0, 5]);
  // the hostile token's own page is read as well
  assert.equal((await readTokenLocks(client, bad[1].address, { vault: VAULT })).locks[0].counted, false);
});

test("askEach: each hostile token fails alone and every honest one is read", async () => {
  const client = clientWith({ [TOKEN]: erc20State([[VAULT, 150n]]), ...hostile });
  const tokens = [bad[0].address, bad[1].address, TOKEN, bad[2].address, bad[3].address, TOKEN];
  const contracts = tokens.flatMap((address) => [{ address, abi: erc20Abi, functionName: "balanceOf", args: [VAULT] } as const, { address, abi: erc20Abi, functionName: "totalSupply" } as const]);
  assert.ok(unanswered(await client.multicall({ allowFailure: true, contracts })), "the plain batch is dropped, or this test proves nothing");
  const res = answered(await askEach(client, { per: 2, contracts }));
  assert.equal(res.length, 12);
  res.forEach((r, i) => assert.equal(r.status, tokens[i >> 1] === TOKEN ? "success" : "failure", `call ${i}`));
  assert.deepEqual([res[4].result, res[10].result], [150n, 150n]);
});

test("askEach: a network that does not answer is asked once and stays unanswered", async () => {
  let asked = 0;
  const silent = createPublicClient({ chain: xLayer, transport: custom({ request: async () => (asked++, Promise.reject(new Error("fetch failed"))) }, { retryCount: 0 }) });
  const res = await askEach(silent, { contracts: [TOKEN, NFT].map((address) => ({ address, abi: erc20Abi, functionName: "symbol" }) as const) });
  assert.ok(res.every((r) => unanswered([r])));
  assert.equal(asked, 1);
});

test("a release counts as done when the token charged the sender on top", () => {
  const at = (amount: bigint, released = false) => ({ isNFT: false, amount, released }) as LockInfo;
  assert.equal(wasReleased(at(100n), at(50n), 50n), true);
  assert.equal(wasReleased(at(100n), at(45n), 50n), true);
  assert.equal(wasReleased(at(100n), at(0n, true), 100n), true);
  assert.equal(wasReleased(at(100n), at(100n), 50n), false);
  assert.equal(wasReleased(at(100n), at(51n), 50n), false);
});
