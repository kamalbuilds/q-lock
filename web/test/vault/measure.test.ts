import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Hex } from "viem";
import { ALICE, BOB, TOKEN, clientWith, erc20State } from "./harness.ts";
import { measureArrival } from "../../lib/vault/measure.ts";

const TAX_CODE: Hex = JSON.parse(readFileSync(new URL("../../../out/PQLockVault.t.sol/TaxToken.json", import.meta.url), "utf8")).deployedBytecode.object;
const held = erc20State([[ALICE, 1000n]]);
const send = { token: TOKEN, from: ALICE, to: BOB, amount: 100n };

test("a transfer fee is known before anyone signs: 5 of 100 stay behind, and a plain token loses nothing", async () => {
  // what the client sends per call has to add up with the harness's own overrides, so both are merged here
  const on = (code: Hex) => ({ call: (a: Parameters<ReturnType<typeof clientWith>["call"]>[0]) => clientWith({ [TOKEN]: { ...held, code }, [ALICE]: { code: a.stateOverride![0].code } }).call({ ...a, stateOverride: undefined }) });
  assert.equal(await measureArrival(on(TAX_CODE) as never, send), 95n);
  assert.equal(await measureArrival(on(held.code!) as never, send), 100n);
  await assert.rejects(measureArrival(on(held.code!) as never, { ...send, amount: 1001n }), "more than the wallet holds");
});
