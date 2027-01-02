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
