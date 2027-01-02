// node scripts/gas.mjs [LOCKS]
// What deploy, the e2e and LOCKS seed locks cost, from eth_estimateGas on X Layer mainnet. Sends nothing and needs no key or balance.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createPublicClient, http, encodeDeployData, encodeFunctionData, encodeAbiParameters, keccak256, formatEther, parseAbi, toHex, pad } from 'viem';
import { xLayer } from 'viem/chains';
import * as ml from 'xlayer-pqc/ml-dsa';
import * as slh from 'xlayer-pqc/slh-dsa';
import { lockDigest } from './digests.mjs';

const from = '0x674065f86cC54afD848AC0C12F172beccF763dBe';
const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b';
const vault = '0x000000000000000000000000000000000000dEaD'; // the vault's code is placed here by state override
const pub = createPublicClient({ chain: xLayer, transport: http(process.env.RPC_URL ?? 'https://rpc.xlayer.tech') });
const { abi, bytecode } = JSON.parse(readFileSync('out/PQLockVault.sol/PQLockVault.json'));
const n = BigInt(process.argv[2] ?? 10);
const est = async (tx, over = {}) => BigInt(await pub.request({ method: 'eth_estimateGas', params: [{ from, ...tx }, 'latest', over] }));
const call = (tx, over = {}) => pub.request({ method: 'eth_call', params: [{ from, ...tx }, 'latest', over] });

const creation = encodeDeployData({ abi, bytecode: bytecode.object, args: [from] });
const code = await call({ data: creation });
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
const digest = lockDigest(vault, [from, WOKB, amount, until, keccak256(ml.toHex(m.publicKey)), slh.toHex(s.publicKey), until]);
const lock = data('lock', [WOKB, amount, until, until, { mlDsaPk: ml.toHex(m.publicKey), mlDsaSig: ml.toHex(ml.sign(m.secretKey, ml.fromHex(digest, 32))), slhDsaPk: slh.toHex(s.publicKey), slhDsaSig: slh.toHex(slh.sign(s.secretKey, slh.fromHex(digest, 32))) }]);
// The real precompiles, called by the vault itself: a good pair of signatures locks, a spoiled one must not.
const cut = lock.length / 2; // lands inside the SLH-DSA signature
const spoiled = lock.slice(0, cut) + (lock[cut] === '0' ? '1' : '0') + lock.slice(cut + 1);
if (await call({ to: vault, data: spoiled }, over).then(() => true, () => false)) throw new Error('the vault took a spoiled signature');
console.log('vault calling the live precompiles: lock', BigInt(await call({ to: vault, data: lock }, over)), 'made, spoiled signature refused');
const gas = {
  deploy: await est({ data: creation }),
  wrap: await est({ to: WOKB, data: data('deposit', [], erc20) }),
  approve: await est({ to: WOKB, data: data('approve', [vault, amount], erc20) }),
  lock: await est({ to: vault, data: lock }, over),
};
console.log(gas);
// extend, unlock and the refused release carry the same two signatures as a lock and write less, so a lock is their ceiling
const e2e = gas.wrap + gas.approve + 4n * gas.lock;
const seed = gas.wrap + gas.approve + n * gas.lock;
const total = gas.deploy + e2e + seed;
const price = await pub.getGasPrice();
console.log('gas: deploy', gas.deploy, 'e2e', e2e, n + ' seed locks', seed, 'total', total);
console.log('gas price', price, 'wei, block', await pub.getBlockNumber());
console.log('L2 fee', formatEther(total * price), 'OKB. At 5x the gas price:', formatEther(total * price * 5n), 'OKB');
const oracle = '0x420000000000000000000000000000000000000F';
if ((await pub.getCode({ address: oracle })) !== undefined) {
  const l1 = async (d) => pub.readContract({ address: oracle, abi: parseAbi(['function getL1Fee(bytes) view returns (uint256)']), functionName: 'getL1Fee', args: [d] });
  const l1Total = (await l1(creation)) + (n + 4n) * (await l1(lock));
  console.log('L1 data fee', formatEther(l1Total), 'OKB');
}
