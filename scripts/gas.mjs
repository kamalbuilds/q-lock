// node scripts/gas.mjs [LOCKS]
// What deploy, the e2e and LOCKS seed locks cost, from eth_estimateGas on X Layer mainnet. Sends nothing and needs no key or balance.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createPublicClient, http, encodeFunctionData, encodeAbiParameters, keccak256, formatEther, parseAbi, toHex, pad } from 'viem';
import { xLayer } from 'viem/chains';
import * as ml from 'xlayer-pqc/ml-dsa';
import * as slh from 'xlayer-pqc/slh-dsa';

const from = '0x674065f86cC54afD848AC0C12F172beccF763dBe';
const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b';
const vault = '0x000000000000000000000000000000000000dEaD'; // the vault's code is placed here by state override
const pub = createPublicClient({ chain: xLayer, transport: http(process.env.RPC_URL ?? 'https://rpc.xlayer.tech') });
const { abi, bytecode } = JSON.parse(readFileSync('out/PQLockVault.sol/PQLockVault.json'));
const n = BigInt(process.argv[2] ?? 10);
const est = async (tx, over = {}) => BigInt(await pub.request({ method: 'eth_estimateGas', params: [{ from, ...tx }, 'latest', over] }));
const call = (tx, over = {}) => pub.request({ method: 'eth_call', params: [{ from, ...tx }, 'latest', over] });

const code = await call({ data: bytecode.object });
const erc20 = parseAbi(['function deposit() payable', 'function approve(address,uint256)', 'function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)']);
const amount = 5n * 10n ** 14n;
const word = (v) => pad(toHex(v), { size: 32 });
const at = (types, values) => keccak256(encodeAbiParameters(types, values));
const data = (functionName, args, a = abi) => encodeFunctionData({ abi: a, functionName, args });

// find WOKB's balance and allowance slots, so a lock can be estimated without holding any
const A = [{ type: 'address' }, { type: 'uint256' }];
const B = [{ type: 'address' }, { type: 'bytes32' }];
const find = async (key, read) => {
  for (let i = 0n; i < 60n; i++) {
    const slot = key(i);
    if (BigInt(await call({ to: WOKB, data: read }, { [WOKB]: { stateDiff: { [slot]: word(amount) } } })) === amount) return slot;
  }
  throw new Error('storage slot not found');
};
const bal = await find((i) => at(A, [from, i]), data('balanceOf', [from], erc20));
const alw = await find((i) => at(B, [vault, at(A, [from, i])]), data('allowance', [from, vault], erc20));
const over = { [vault]: { code }, [WOKB]: { stateDiff: { [bal]: word(amount), [alw]: word(amount) } } };

const m = ml.keygenFromSeed(new Uint8Array(randomBytes(32)));
const s = slh.keygenFromSeed(new Uint8Array(randomBytes(48)));
const until = (await pub.getBlock()).timestamp + 86400n;
const lock = async (dual) => {
  const slhPk = dual ? slh.toHex(s.publicKey) : '0x' + '00'.repeat(32);
  const digest = await call({ to: vault, data: data('lockDigest', [from, WOKB, amount, until, slhPk]) }, over);
  const proof = { mlDsaPk: ml.toHex(m.publicKey), mlDsaSig: ml.toHex(ml.sign(m.secretKey, ml.fromHex(digest, 32))), slhDsaPk: slhPk, slhDsaSig: dual ? slh.toHex(slh.sign(s.secretKey, slh.fromHex(digest, 32))) : '0x' };
  return data('lock', [WOKB, amount, until, proof]);
};
const [single, dual] = [await lock(false), await lock(true)];
const gas = {
  deploy: await est({ data: bytecode.object }),
  wrap: await est({ to: WOKB, data: data('deposit', [], erc20) }),
  approve: await est({ to: WOKB, data: data('approve', [vault, amount], erc20) }),
  lockOneKey: await est({ to: vault, data: single }, over),
  lockTwoKeys: await est({ to: vault, data: dual }, over),
};
console.log(gas);
// extend and unlock carry the same two signatures as a two-key lock and write less, so that lock is their ceiling
const e2e = gas.wrap + gas.approve + gas.lockOneKey + 2n * gas.lockTwoKeys;
const seed = gas.wrap + gas.approve + n * gas.lockTwoKeys;
const total = gas.deploy + e2e + seed;
const price = await pub.getGasPrice();
console.log('gas: deploy', gas.deploy, 'e2e', e2e, n + ' seed locks', seed, 'total', total);
console.log('gas price', price, 'wei, block', await pub.getBlockNumber());
console.log('L2 fee', formatEther(total * price), 'OKB. At 5x the gas price:', formatEther(total * price * 5n), 'OKB');
const oracle = '0x420000000000000000000000000000000000000F';
if ((await pub.getCode({ address: oracle })) !== undefined) {
  const l1 = async (d) => pub.readContract({ address: oracle, abi: parseAbi(['function getL1Fee(bytes) view returns (uint256)']), functionName: 'getL1Fee', args: [d] });
  const l1Total = (await l1(bytecode.object)) + (await l1(single)) + (n + 2n) * (await l1(dual));
  console.log('L1 data fee', formatEther(l1Total), 'OKB');
}
