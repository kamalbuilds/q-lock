import { signSlh } from "./sign.ts";

// SLH-DSA signing takes seconds, so it runs here instead of freezing the page. The seed arrives by postMessage
// inside this browser only, and is wiped before the worker answers.
const scope = self as unknown as { onmessage: ((e: { data: { seed: Uint8Array; digest: Uint8Array } }) => void) | null; postMessage(m: unknown): void };

scope.onmessage = ({ data }) => {
  try {
    scope.postMessage({ sig: signSlh(data.seed, data.digest) });
  } catch (e) {
    scope.postMessage({ error: e instanceof Error ? e.message : "signing failed" });
  } finally {
    data.seed.fill(0);
  }
};
