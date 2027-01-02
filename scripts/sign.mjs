// Test signer: node sign.mjs <seedByte> <digest> <withSlh 0|1>
// Prints abi.encode(mlDsaPk, mlDsaSig, slhDsaPk, slhDsaSig) made by the real xlayer-pqc SDK.
import * as ml from 'xlayer-pqc/ml-dsa';
import * as slh from 'xlayer-pqc/slh-dsa';
const [seed, digest, withSlh] = process.argv.slice(2);
const msg = ml.fromHex(digest, 32);
const m = ml.keygenFromSeed(new Uint8Array(32).fill(Number(seed)));
const s = slh.keygenFromSeed(new Uint8Array(48).fill(Number(seed)));
const hex = (b) => ml.toHex(b).slice(2);
const word = (n) => n.toString(16).padStart(64, '0');
const dyn = (b) => word(b.length) + hex(b).padEnd(Math.ceil(b.length / 32) * 64, '0');
const sig = withSlh === '1' && BigInt(digest) ? slh.sign(s.secretKey, msg) : new Uint8Array(0);
const parts = [dyn(m.publicKey), dyn(ml.sign(m.secretKey, msg)), dyn(sig)];
const o1 = 128, o2 = o1 + parts[0].length / 2, o3 = o2 + parts[1].length / 2;
process.stdout.write('0x' + word(o1) + word(o2) + (withSlh === '1' ? hex(s.publicKey) : word(0)) + word(o3) + parts.join(''));
