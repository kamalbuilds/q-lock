import type { ContractFunctionParameters, MulticallReturnType, PublicClient } from "viem";

type Result = { status: "success" | "failure"; error?: unknown };

/**
 * True when part of a multicall never got an answer. viem reports a dropped batch as one failure per call in it, the same
 * shape as a contract that reverted, but its error names aggregate3, the batch itself, instead of the function asked for.
 */
export const unanswered = (results: readonly Result[]) => results.some((r) => r.status === "failure" && (r.error as { functionName?: string })?.functionName === "aggregate3");

export class NoAnswerError extends Error {}

/** The results as they came, or a NoAnswerError: silence from the network must never read as a fact about a contract. */
export function answered<T extends readonly Result[]>(results: T): T {
  if (unanswered(results)) throw new NoAnswerError("X Layer did not answer every read.");
  return results;
}

/** Reads again, for about five seconds, until ok: the public RPC can be a block behind the receipt it just gave. Then the last answer, or its error. */
export async function readUntil<T>(read: () => Promise<T>, ok: (t: T) => boolean = () => true, wait = 1000): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const t = await read();
      if (ok(t) || i === 5) return t;
    } catch (e) {
      if (i === 5) throw e;
    }
    await new Promise((done) => setTimeout(done, wait));
  }
}

/** The chain did answer: a call in the batch burned all its gas or returned megabytes, which drops every other call with it. */
const outOfGas = (r: Result | undefined) => {
  for (let e = r?.error as { code?: number; message?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) if (e.code === -32003 || /out of gas/i.test(e.message ?? "")) return true;
  return false;
};

/**
 * A multicall over contracts anyone could have written, with `per` calls for each contract. When one of them drops its batch, the
 * batch is halved until only that contract is left, whose calls are then reported as failed like a revert. Calls the network did
 * not answer stay unanswered.
 */
export async function askEach<const C extends readonly ContractFunctionParameters[]>(client: PublicClient, o: { contracts: C; per?: number; blockNumber?: bigint }): Promise<MulticallReturnType<C, true>> {
  const per = o.per ?? 1;
  const out: Result[] = [];
  const settle = async (groups: number[]): Promise<void> => {
    const res = (await client.multicall({ allowFailure: true, blockNumber: o.blockNumber, contracts: groups.flatMap((g) => o.contracts.slice(g * per, g * per + per)) })) as Result[];
    const lost = groups.filter((g, i) => {
      const part = res.slice(i * per, i * per + per);
      const dropped = outOfGas(part.find((r) => unanswered([r])));
      if (dropped && groups.length > 1) return true;
      part.forEach((r, k) => (out[g * per + k] = dropped && unanswered([r]) ? { status: "failure", error: new Error("the contract used up the whole call") } : r));
      return false;
    });
    const half = Math.ceil(lost.length / 2);
    if (lost.length) await Promise.all([lost.slice(0, half), lost.slice(half)].filter((g) => g.length).map(settle));
  };
  if (o.contracts.length) await settle(Array.from({ length: o.contracts.length / per }, (_, i) => i));
  return out as MulticallReturnType<C, true>;
}
