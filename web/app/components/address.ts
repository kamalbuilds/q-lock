export type Diagnosis = { ok: true; address: string } | { ok: false; message: string };

const FULL = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/;

/** Turns whatever a trader pasted into an address, or says in plain words what is wrong with it. Checksums are left to the server. */
export function diagnoseAddress(raw: string): Diagnosis {
  const text = raw.trim().replace(/^["'`]+|["'`]+$/g, "");
  if (!text) return { ok: false, message: "Paste a token address first. It starts with 0x." };
  const hit = text.match(FULL);
  if (hit) return { ok: true, address: hit[0] };
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.(eth|okb|xyz|id)$/i.test(text))
    return { ok: false, message: "Names like that do not work here. Paste the token's 0x contract address." };
  if (/^[0-9a-fA-F]{40}$/.test(text)) return { ok: false, message: "The 0x at the start is missing. Add 0x in front of the address." };
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text) && !/^0x/i.test(text))
    return { ok: false, message: "That looks like a Solana address. Q-Lock reads X Layer, so paste a 0x address." };
  if (/^0x/i.test(text)) {
    const body = text.slice(2);
    const bad = body.search(/[^0-9a-fA-F]/);
    if (bad !== -1) return { ok: false, message: `Character ${bad + 3} is "${body[bad]}". After 0x, only the digits 0 to 9 and the letters a to f are allowed.` };
    if (body.length < 40) return { ok: false, message: `Too short. An address is 42 characters with the 0x. This one is ${text.length}.` };
    return { ok: false, message: `Too long. An address is 42 characters with the 0x. This one is ${text.length}.` };
  }
  return { ok: false, message: "That is not an address. Paste the token's contract address. It starts with 0x and is 42 characters long." };
}

export const shortAddress = (a: string) => `${a.slice(0, 6)}\u2026${a.slice(-4)}`;
export const explorerUrl = (a: string) => `https://www.oklink.com/x-layer/address/${a}`;
export const txUrl = (h: string) => `https://www.oklink.com/x-layer/tx/${h}`;

/** OKX pages for everything the proof page leaves out. Both formats checked live on X Layer. */
export const okxTokenUrl = (a: string) => `https://web3.okx.com/token/x-layer/${a}`;
export const okxBuyUrl = (a: string) => `https://web3.okx.com/dex-swap?inputChain=196&outputChain=196&outputCurrency=${a}`;
