// Calls both live X Layer precompiles with a valid and a tampered signature.
import { randomBytes } from 'node:crypto';
import * as ml from 'xlayer-pqc/ml-dsa';
import * as slh from 'xlayer-pqc/slh-dsa';
const RPC = process.env.RPC_URL ?? 'https://rpc.xlayer.tech';
const call = async (method, params) => {
  const r = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.result;
};
const msg = new Uint8Array(randomBytes(32));
const flip = (s) => { const c = s.slice(); c[100] ^= 1; return c; };
const m = ml.generate(), s = slh.generate();
const ms = ml.sign(m.secretKey, msg), ss = slh.sign(s.secretKey, msg);
console.log('chain', parseInt(await call('eth_chainId', []), 16), 'block', parseInt(await call('eth_blockNumber', []), 16));
const cases = [
  ['ML-DSA-65 valid', ml.ethCallRequest(ml.encodeVerifyInput(m.publicKey, ms, msg)), 1n],
  ['ML-DSA-65 tampered', ml.ethCallRequest(ml.encodeVerifyInput(m.publicKey, flip(ms), msg)), 0n],
  ['SLH-DSA valid', slh.ethCallRequest(slh.encodeVerifyInput(s.publicKey, msg, ss)), 1n],
  ['SLH-DSA tampered', slh.ethCallRequest(slh.encodeVerifyInput(s.publicKey, msg, flip(ss))), 0n],
];
let bad = 0;
for (const [name, req, want] of cases) {
  const out = await call('eth_call', [req, 'latest']);
  const ok = out.length === 66 && BigInt(out) === want;
  if (!ok) bad++;
  console.log(ok ? 'PASS' : 'FAIL', name, out);
}
process.exit(bad);
