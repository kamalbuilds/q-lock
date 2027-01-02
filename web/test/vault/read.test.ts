import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, custom, encodeEventTopics, getAddress, type Address, type Hex } from "viem";
import { xLayer } from "viem/chains";
import { ALICE, BOB, NFT, TOKEN, VAULT, clientWith, erc20State, nftState, seedVault, type SeedLock } from "./harness.ts";
import { vaultAbi } from "../../lib/vault/abi.ts";
import { NFT_MANAGERS, NftNotAllowedError, PERMANENT } from "../../lib/vault/config.ts";
import { checkLockTarget, findLockTx, readAllLocks, readLock, readBacking, readLockFee, readPayout, readTokenLocks, stillThere } from "../../lib/vault/read.ts";

// Reads run against the compiled vault from out/ on X Layer, with storage placed through eth_call state overrides.
// The lock index is its id. Token ids are 7, 9, 11, 12, 13.

const PAST = 1_700_000_000n;
const FUTURE = 1_900_000_000n;
const h = (n: number) => ("0x" + n.toString(16).padStart(64, "0")) as Hex;
const mk = (i: number, l: Partial<SeedLock>): SeedLock => ({ token: TOKEN, unlockTime: FUTURE, creator: ALICE, lockedAtBlock: BigInt(100 + i), amount: 100n, mlDsaPkHash: h(i + 1), ...l });
const nft = (i: number, tokenId: bigint, l: Partial<SeedLock> = {}) => mk(i, { token: NFT, isNFT: true, amount: tokenId, ...l });
const locks: SeedLock[] = [
  mk(0, {}),
  mk(1, { released: true, amount: 0n }),
  mk(2, { unlockTime: PAST, amount: 50n, slhDsaPk: h(99) }),
  nft(3, 7n),
  nft(4, 9n),
  nft(5, 7n, { unlockTime: PERMANENT, slhDsaPk: h(98) }),
  nft(6, 11n),
  nft(7, 12n, { released: true }),
  nft(8, 13n),
];
const o = { [VAULT]: seedVault(locks, 12345n), [TOKEN]: erc20State([[VAULT, 150n]]), [NFT]: nftState([[7n, VAULT], [9n, VAULT], [11n, ALICE], [12n, BOB]]) };
const client = clientWith(o);

const counted = (xs: { id: bigint; counted: boolean }[]) => xs.filter((x) => x.counted).map((x) => Number(x.id));

test("readAllLocks: every lock at one block, the vault's own getLock fields, and who counts", async () => {
  const all = await readAllLocks(client, { vault: VAULT });
  assert.equal(all.total, 9n);
  assert.equal(all.locks.length, 9);
  assert.ok(all.locks.every((l, i) => l.id === BigInt(i) && l.block === all.block));
  assert.deepEqual(counted(all.locks), [0, 2, 4, 5]);
  const [l0, l1, l2, l3, l4, l5, l6, l7, l8] = all.locks;
  assert.deepEqual([l0.isNFT, l0.released, l0.permanent, l0.lockedAtBlock, l0.creator, l0.token], [false, false, false, 100n, ALICE, TOKEN]);
  assert.equal(l0.isNFT === false && l0.amount, 100n);
  assert.equal(l1.released, true);
  assert.deepEqual([l2.released, l2.counted], [false, true]); // unlock time passed, still held: not closed
  assert.ok(l3.isNFT && l4.isNFT && l5.isNFT && l6.isNFT && l7.isNFT && l8.isNFT);
  if (!(l3.isNFT && l4.isNFT && l5.isNFT && l6.isNFT && l7.isNFT && l8.isNFT)) return;
  assert.deepEqual([l3.tokenId, l3.newest, l3.vaultOwns, l3.counted], [7n, false, true, false]); // superseded by lock 5
  assert.deepEqual([l5.tokenId, l5.newest, l5.vaultOwns, l5.counted, l5.permanent], [7n, true, true, true, true]);
  assert.deepEqual([l6.newest, l6.vaultOwns, l6.counted], [true, false, false]); // the id left the vault
  assert.deepEqual([l7.released, l7.counted], [true, false]);
  assert.deepEqual([l8.vaultOwns, l8.counted], [false, false]); // ownerOf reverts
});

test("readTokenLocks pages agree with readAllLocks and with readLock", async () => {
  const all = (await readAllLocks(client, { vault: VAULT })).locks;
  const seen: bigint[] = [];
  let offset: bigint | null = 0n;
  const offsets: (bigint | null)[] = [];
  while (offset !== null) {
    const page = await readTokenLocks(client, NFT, { offset, limit: 2n, vault: VAULT });
    assert.equal(page.total, 6n);
    assert.equal(page.offset, offset);
    for (const l of page.locks) {
      const { block: _a, ...got } = l;
      const { block: _b, ...want } = all[Number(l.id)];
      assert.deepEqual(got, want, `lock ${l.id} differs between the paged and the full read`);
      seen.push(l.id);
    }
    offsets.push(page.nextOffset);
    offset = page.nextOffset;
  }
  assert.deepEqual(seen, [3n, 4n, 5n, 6n, 7n, 8n]);
  assert.deepEqual(offsets, [2n, 4n, null]);
  const erc20 = await readTokenLocks(client, TOKEN, { vault: VAULT });
  assert.deepEqual([erc20.total, erc20.nextOffset, counted(erc20.locks)], [3n, null, [0, 2]]);
  assert.equal((await readTokenLocks(client, getAddress("0x00000000000000000000000000000000000fa009"), { vault: VAULT })).locks.length, 0);
  for (const l of all) {
    const { block: _a, ...got } = await readLock(client, l.id, VAULT);
    const { block: _b, ...want } = l;
    assert.deepEqual(got, want);
  }
  await assert.rejects(readLock(client, 9n, VAULT), /lock 9 does not exist/);
});

test("the readers see what the contract stores: getLock fields match the seed", async () => {
  for (const [i, l] of locks.entries()) {
    const raw = await client.readContract({ address: VAULT, abi: vaultAbi, functionName: "getLock", args: [BigInt(i)] });
    assert.deepEqual([raw.token, raw.unlockTime, raw.released, raw.isNFT, raw.creator, raw.lockedAtBlock, raw.amount, raw.slhDsaPk], [l.token, l.unlockTime, !!l.released, !!l.isNFT, l.creator, l.lockedAtBlock, l.amount, l.slhDsaPk ?? h(0)]);
  }
});

test("readLockFee returns the vault's fee", async () => {
  assert.equal(await readLockFee(client, VAULT), 12345n);
});

test("readPayout: all of it while the vault has what it owes, a share once the token shrank the balance", async () => {
  const at = (held: bigint) => readPayout(clientWith({ ...o, [TOKEN]: erc20State([[VAULT, held]]) }), TOKEN, 60n, VAULT);
  assert.deepEqual(await at(150n), { owed: 150n, held: 150n, pays: 60n });
  assert.deepEqual(await at(900n), { owed: 150n, held: 900n, pays: 60n });
  assert.deepEqual(await at(75n), { owed: 150n, held: 75n, pays: 30n });
});

test("only what the vault still has of a token is counted", async () => {
  const count = async (held: bigint) => {
    const c = clientWith({ ...o, [TOKEN]: erc20State([[VAULT, held]]) });
    const all = (await readAllLocks(c, { vault: VAULT })).locks;
    return stillThere(all, await readBacking(c, [TOKEN], VAULT)).map((l) => l.amount);
  };
  assert.deepEqual(await count(150n), [100n, 0n, 50n]);
  assert.deepEqual(await count(900n), [100n, 0n, 50n]);
  assert.deepEqual(await count(75n), [50n, 0n, 25n]);
  assert.deepEqual(await count(0n), [0n, 0n, 0n]);
  // a token that burns every call about its balance has nothing anyone can count on
  const mute = clientWith({ ...o, [TOKEN]: { code: "0x5b600056" } });
  assert.equal((await readBacking(mute, [TOKEN], VAULT)).get(TOKEN)?.held, 0n);
  assert.deepEqual(stillThere((await readAllLocks(client, { vault: VAULT })).locks, new Map()), [], "a token nobody could ask about is not counted");
});

test("findLockTx asks one block of logs for this lock's Locked event", async () => {
  const hash = h(0xabc);
  const seen: unknown[] = [];
  const serve = (logs: unknown[]) => createPublicClient({ chain: xLayer, transport: custom({ request: async ({ method, params }: { method: string; params?: unknown }) => (method === "eth_getLogs" ? (seen.push((params as unknown[])[0]), logs) : Promise.reject(new Error(method))) }) });
  const topics = encodeEventTopics({ abi: vaultAbi, eventName: "Locked", args: { id: 5n, token: NFT, creator: ALICE } });
  const log = { address: VAULT, topics, data: "0x" + "0".repeat(320), blockNumber: "0x69", blockHash: h(1), transactionHash: hash, transactionIndex: "0x0", logIndex: "0x0", removed: false };
  assert.equal(await findLockTx(serve([log]) as never, { id: 5n, lockedAtBlock: 105n }, VAULT), hash);
  const q = seen[0] as { address: string; fromBlock: string; toBlock: string; topics: string[] };
  assert.deepEqual([q.address.toLowerCase(), q.fromBlock, q.toBlock, q.topics[0], q.topics[1]], [VAULT.toLowerCase(), "0x69", "0x69", topics[0], topics[1]]);
  await assert.rejects(findLockTx(serve([]) as never, { id: 5n, lockedAtBlock: 105n }, VAULT), /no Locked event for lock 5/);
});

test("checkLockTarget decides like the vault and refuses other NFT collections", async () => {
  const live = clientWith({});
  assert.equal(await checkLockTarget(live, getAddress("0xe538905cf8410324e03A5A23C1c177a474D59b2b")), "erc20"); // WOKB
  assert.equal(await checkLockTarget(live, NFT_MANAGERS.uniswapV3), "nft");
  assert.equal(await checkLockTarget(live, NFT_MANAGERS.uniswapV4), "nft");
  assert.equal(await checkLockTarget(client, TOKEN), "erc20");
  await assert.rejects(checkLockTarget(client, NFT), NftNotAllowedError);
  // an address with no code is not an NFT
  assert.equal(await checkLockTarget(live, getAddress("0x00000000000000000000000000000000000fa009") as Address), "erc20");
});
