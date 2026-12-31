import { createHmac } from "node:crypto";

// OKX Onchain OS Open API client. Auth: https://web3.okx.com/onchainos/dev-docs/home/api-access-and-usage
const BASE = "https://web3.okx.com";

function credentials() {
  const key = process.env.OKX_API_KEY;
  const secret = process.env.OKX_API_SECRET;
  const passphrase = process.env.OKX_API_PASSPHRASE;
  return key && secret && passphrase ? { key, secret, passphrase } : null;
}

export const okxConfigured = () => credentials() !== null;

/** Signed request. GET params go in the query string (part of the signed path), POST payload is the JSON body. Returns the first element of `data`. */
export async function okxCall(
  method: "GET" | "POST",
  path: string,
  payload: Record<string, string> | Record<string, string>[],
): Promise<Record<string, unknown>> {
  const c = credentials();
  if (!c) throw new Error("okx credentials not set");
  const query = method === "GET" ? `?${new URLSearchParams(payload as Record<string, string>)}` : "";
  const body = method === "POST" ? JSON.stringify(payload) : "";
  const timestamp = new Date().toISOString();
  const sign = createHmac("sha256", c.secret).update(timestamp + method + path + query + body).digest("base64");
  const res = await fetch(BASE + path + query, {
    method,
    headers: {
      "Content-Type": "application/json",
      "OK-ACCESS-KEY": c.key,
      "OK-ACCESS-SIGN": sign,
      "OK-ACCESS-TIMESTAMP": timestamp,
      "OK-ACCESS-PASSPHRASE": c.passphrase,
    },
    body: body || undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 402) throw new Error("okx 402: monthly free quota exhausted, x402 payment or subscription required");
  const json = (await res.json().catch(() => null)) as { code?: string; msg?: string; data?: unknown } | null;
  if (!res.ok || json?.code !== "0") throw new Error(`okx http ${res.status} code ${json?.code}: ${json?.msg}`);
  const first = Array.isArray(json.data) ? json.data[0] : json.data;
  if (!first || typeof first !== "object") throw new Error("okx returned no data for this token");
  return first as Record<string, unknown>;
}
