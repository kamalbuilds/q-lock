import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, custom, getAddress, parseAbi } from "viem";
import { xLayer } from "viem/chains";
import { fmtHolds } from "../../app/components/format.ts";
import { NFT_MANAGERS } from "../../lib/vault/config.ts";
import { amountsOf, isLiquidity, readPositions } from "../../lib/vault/position.ts";
import { clientWith, TOKEN } from "./harness.ts";

const live = clientWith({});
/** X Layer as it was, so the positions named here stay what they are. */
const BLOCK = 80125539n;
const V3 = NFT_MANAGERS.uniswapV3, V4 = NFT_MANAGERS.uniswapV4;

test("an empty position is never locked liquidity", async () => {
  const [empty, hooked, none] = await readPositions(live, [{ manager: V3, tokenId: 23n }, { manager: V4, tokenId: 58238n }, { manager: V4, tokenId: 99_999_999n }], BLOCK);
  assert.equal(empty?.empty, true);
  assert.equal(isLiquidity(empty), false);
  assert.equal(isLiquidity(empty, empty!.pair[0].address), false);
  assert.equal(none, null);
  assert.equal(isLiquidity(none), false);
  assert.equal(hooked?.hook, getAddress("0x56C67Ec168bD759a30080bf64Bd552BCF26Ee8ec"));
  assert.equal(isLiquidity(hooked, hooked!.pair[1].address), true);
  assert.equal(isLiquidity(hooked, TOKEN), false, "another token's position");
});

test("the amounts are what Uniswap itself would pay out", async () => {
  const abi = parseAbi([
    "function totalSupply() view returns (uint256)",
    "function tokenByIndex(uint256) view returns (uint256)",
    "function ownerOf(uint256) view returns (address)",
    "function positions(uint256) view returns (uint96, address, address, address, uint24, int24, int24, uint128, uint256, uint256, uint128, uint128)",
    "struct D { uint256 tokenId; uint128 liquidity; uint256 amount0Min; uint256 amount1Min; uint256 deadline; }",
    "function decreaseLiquidity(D) payable returns (uint256 amount0, uint256 amount1)",
  ]);
  const at = { address: V3, abi, blockNumber: BLOCK } as const;
  const count = await live.readContract({ ...at, functionName: "totalSupply" });
  let seen = 0;
  for (let i = 1n; i < 30n && seen < 3; i++) {
    const tokenId = await live.readContract({ ...at, functionName: "tokenByIndex", args: [count - i] });
    const liquidity = (await live.readContract({ ...at, functionName: "positions", args: [tokenId] }))[7];
    if (!liquidity) continue;
    const account = await live.readContract({ ...at, functionName: "ownerOf", args: [tokenId] });
    const { result } = await live.simulateContract({ ...at, account, functionName: "decreaseLiquidity", args: [{ tokenId, liquidity, amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n }] });
    const [p] = await readPositions(live, [{ manager: V3, tokenId }], BLOCK);
    p!.pair.forEach((s, k) => {
      const off = s.amount! > result[k] ? s.amount! - result[k] : result[k] - s.amount!;
      // one part in a million: the page shows four digits
      assert.ok(off * 1_000_000n <= result[k] + 2_000_000n, `position ${tokenId} side ${k}: ${s.amount} against ${result[k]}`);
    });
    seen++;
  }
  assert.equal(seen, 3, "three open positions compared");
});

test("the same position at the same block never shows two amounts, whatever the price does since", async () => {
  // two screens of one lock once showed 1,206.98 USDC and 670.94 USDC over the same block number
  const [p] = await readPositions(live, [{ manager: V3, tokenId: 106_492n }], 80_126_615n);
  assert.equal(fmtHolds(p!.pair), "1,206.98 USDC and 0 WOKB");
});

test("outside its range a position holds one token only", () => {
  const q = 2n ** 96n;
  assert.equal(amountsOf(10n ** 20n, q, 100, 200)[1], 0n);
  assert.equal(amountsOf(10n ** 20n, q, -200, -100)[0], 0n);
  assert.ok(amountsOf(10n ** 20n, q, -100, 100).every((n) => n > 0n));
  assert.equal(fmtHolds([{ symbol: "A", amount: 5n * 10n ** 18n, decimals: 18 }, { symbol: "B", amount: 2_500_000n, decimals: 6 }]), "5 A and 2.5 B");
  assert.equal(fmtHolds([{ symbol: "A", amount: null, decimals: 0 }, { symbol: "B", amount: 1n, decimals: 6 }]), null);
});

test("a node a few blocks behind is asked again, a position that does not exist is not", async () => {
  const said: string[] = [];
  const silent = { readContract: async () => (said.push("x"), Promise.reject(new Error("block is out of range"))), multicall: async () => [] } as never;
  assert.deepEqual(await readPositions(silent, [{ manager: NFT_MANAGERS.uniswapV3, tokenId: 1n }], 1n, 0), [null]);
  assert.equal(said.length, 6);
  const client = createPublicClient({ chain: xLayer, transport: custom({ request: async ({ method }) => (said.push(method), Promise.reject(Object.assign(new Error("execution reverted"), { code: 3, data: "0x" }))) }) });
  said.length = 0;
  assert.deepEqual(await readPositions(client, [{ manager: NFT_MANAGERS.uniswapV3, tokenId: 1n }], 1n, 0), [null]);
  assert.ok(said.length < 6, `asked ${said.length} times`);
});
