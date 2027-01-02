import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, custom, encodeFunctionResult, erc20Abi, multicall3Abi } from "viem";
import { xLayer } from "viem/chains";
import { answered, NoAnswerError, unanswered } from "../lib/rpc.ts";

const TOKEN = "0xaCfC9277254f63Ede9C6Bb0521B20121C8654665";
const ask = (request: () => Promise<unknown>) =>
  createPublicClient({ chain: xLayer, transport: custom({ request }, { retryCount: 0 }) }).multicall({
    allowFailure: true,
    contracts: [
      { address: TOKEN, abi: erc20Abi, functionName: "symbol" },
      { address: TOKEN, abi: erc20Abi, functionName: "totalSupply" },
    ],
  });
const returns = (r: { success: boolean; returnData: `0x${string}` }[]) => async () => encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", result: r });

test("a dropped batch is silence, whatever dropped it", async () => {
  for (const error of [new Error("fetch failed"), Object.assign(new Error("rate limited"), { code: -32005 })]) {
    const res = await ask(async () => Promise.reject(error));
    assert.ok(unanswered(res));
    assert.throws(() => answered(res), NoAnswerError);
  }
});

test("a contract that reverts or returns nothing did answer", async () => {
  const res = await ask(returns([{ success: false, returnData: "0x" }, { success: true, returnData: "0x" }]));
  assert.deepEqual(res.map((r) => r.status), ["failure", "failure"]);
  assert.equal(answered(res), res);
});
