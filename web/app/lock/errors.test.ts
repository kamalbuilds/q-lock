import assert from "node:assert/strict";
import { test } from "node:test";
import { ContractFunctionExecutionError, ContractFunctionRevertedError, encodeErrorResult, erc20Abi, HttpRequestError, InsufficientFundsError, TransactionExecutionError, UserRejectedRequestError } from "viem";
import { vaultAbi } from "../../lib/vault/abi.ts";
import { noAnswer, plainError } from "./errors.ts";

const wrapped = (cause: unknown) => new ContractFunctionExecutionError(cause as never, { abi: erc20Abi, functionName: "approve", args: [] });
const reverted = (errorName: "WrongKey") => wrapped(new ContractFunctionRevertedError({ abi: vaultAbi, functionName: "unlock", data: encodeErrorResult({ abi: vaultAbi, errorName }) }));

test("a declined signature is found under everything viem wraps it in", () => {
  const no = new UserRejectedRequestError(new Error("User rejected the request."));
  assert.match(plainError(no), /You declined/);
  assert.match(plainError(wrapped(new TransactionExecutionError(no, { account: null } as never))), /You declined/);
  assert.match(plainError({ code: 4001, message: "nope" }), /You declined/);
});

test("vault errors, an empty wallet and a silent network each get their own sentence", () => {
  assert.match(plainError(reverted("WrongKey")), /not the one that created this lock/);
  assert.match(plainError(wrapped(new InsufficientFundsError())), /Not enough OKB/);
  const silent = wrapped(new HttpRequestError({ url: "https://x.y" }));
  assert.ok(noAnswer(silent));
  assert.match(plainError(silent), /did not answer/);
  assert.match(plainError(wrapped(new ContractFunctionRevertedError({ abi: erc20Abi, functionName: "transfer", data: "0x12345678" }))), /token may limit transfers/);
  assert.equal(plainError(new Error("Own words.")), "Own words.");
  assert.equal(plainError(undefined), "Something went wrong.");
});
