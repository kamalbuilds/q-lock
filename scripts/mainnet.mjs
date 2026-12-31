// node --env-file=.env scripts/mainnet.mjs <deploy | e2e VAULT | seed VAULT [TOKEN...]>
// deploy: puts PQLockVault on X Layer. e2e: real WOKB lock, checks the refusals, then the real unlock.
// seed: tops our own open locks up to 10, opening 8 to 26 days out. Each TOKEN gets one lock of half the deployer's balance, WOKB fills the rest.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, formatEther, decodeEventLog } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { xLayer } from 'viem/chains';
import * as ml from 'xlayer-pqc/ml-dsa';
import * as slh from 'xlayer-pqc/slh-dsa';

const transport = http(process.env.RPC_URL ?? 'https://rpc.xlayer.tech');
const account = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY);
const pub = createPublicClient({ chain: xLayer, transport });
const wallet = createWalletClient({ account, chain: xLayer, transport });
const { abi, bytecode } = JSON.parse(readFileSync('out/PQLockVault.sol/PQLockVault.json'));
const mined = async (label, hash) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(label + ' reverted: ' + hash);
  console.log(label, hash, 'block', r.blockNumber, 'gas', r.gasUsed);
  return r;
};
const [cmd, vault, ...tokens] = process.argv.slice(2);
if ((await pub.getChainId()) !== 196) throw new Error('not X Layer mainnet');
console.log('account', account.address, formatEther(await pub.getBalance(account)), 'OKB');

if (cmd === 'deploy') {
  const r = await mined('deploy', await wallet.deployContract({ abi, bytecode: bytecode.object }));
  console.log('PQLockVault', r.contractAddress);
  const get = (functionName) => pub.readContract({ address: r.contractAddress, abi, functionName });
  if ((await get('lockFee')) !== 0n || (await get('ADMIN')) !== account.address) throw new Error('unexpected fee or admin');
} else if (cmd === 'e2e' || cmd === 'seed') {
  const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b';
  const erc20 = parseAbi(['function deposit() payable', 'function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)', 'function symbol() view returns (string)']);
  if ((await pub.readContract({ address: WOKB, abi: erc20, functionName: 'symbol' })) !== 'WOKB') throw new Error('wrong WOKB address');
  mkdirSync('keys', { recursive: true, mode: 0o700 });
  const seedFile = 'keys/e2e-seeds.json';
  if (!existsSync(seedFile)) writeFileSync(seedFile, JSON.stringify({ ml: randomBytes(32).toString('hex'), slh: randomBytes(48).toString('hex') }), { mode: 0o600 });
  const seeds = JSON.parse(readFileSync(seedFile));
  const m = ml.keygenFromSeed(new Uint8Array(Buffer.from(seeds.ml, 'hex')));
  const s = slh.keygenFromSeed(new Uint8Array(Buffer.from(seeds.slh, 'hex')));
  const none = '0x' + '00'.repeat(32);
  const proof = (digest, dual) => ({
    mlDsaPk: ml.toHex(m.publicKey), mlDsaSig: ml.toHex(ml.sign(m.secretKey, ml.fromHex(digest, 32))),
    slhDsaPk: dual ? slh.toHex(s.publicKey) : none, slhDsaSig: dual ? slh.toHex(slh.sign(s.secretKey, slh.fromHex(digest, 32))) : '0x',
  });
  const read = (functionName, args) => pub.readContract({ address: vault, abi, functionName, args });
  const send = async (label, functionName, args, value) => {
    const { request } = await pub.simulateContract({ account, address: vault, abi, functionName, args, value });
    return mined(label, await wallet.writeContract(request));
  };
  const refuses = async (label, functionName, args, error) => {
    try { await pub.simulateContract({ account, address: vault, abi, functionName, args }); }
    catch (e) { const n = e.walk?.((x) => x.data?.errorName)?.data?.errorName; if (n === error) return console.log('refused as expected:', label, n); throw e; }
    throw new Error(label + ' was accepted');
  };
  if (cmd === 'seed') {
    const count = await read('lockCount');
    const all = await Promise.all(Array.from({ length: Number(count) }, (_, i) => read('getLock', [BigInt(i)])));
    const have = all.filter((l) => l.creator === account.address && !l.released).length;
    const fee = await read('lockFee');
    const start = (await pub.getBlock()).timestamp;
    for (let i = have; i < 10; i++) {
      const token = tokens[i] ?? WOKB;
      let amount = parseEther('0.0002') + BigInt(i) * parseEther('0.00005');
      if (token === WOKB) await mined('wrap OKB', await wallet.writeContract({ address: WOKB, abi: erc20, functionName: 'deposit', value: amount }));
      else amount = (await pub.readContract({ address: token, abi: erc20, functionName: 'balanceOf', args: [account.address] })) / 2n;
      if (amount === 0n) throw new Error('the deployer holds none of ' + token);
      await mined('approve', await wallet.writeContract({ address: token, abi: erc20, functionName: 'approve', args: [vault, amount] }));
      const until = start + BigInt(8 + 2 * i) * 86400n;
      const r = await send('LOCK ' + (i + 1), 'lock', [token, amount, until, proof(await read('lockDigest', [account.address, token, amount, until, slh.toHex(s.publicKey)]), true)], fee);
      const id = r.logs.filter((l) => l.address.toLowerCase() === vault.toLowerCase()).map((l) => decodeEventLog({ abi, ...l })).find((e) => e.eventName === 'Locked').args.id;
      const l = await read('getLock', [id]);
      if (l.creator !== account.address || l.unlockTime !== until || l.released || l.amount === 0n) throw new Error('lock ' + id + ' is not what was asked for');
      console.log(`| ${id} | ${await pub.readContract({ address: token, abi: erc20, functionName: 'symbol' })} | ${l.amount} | ${new Date(Number(until) * 1000).toISOString()} | ${r.transactionHash} |`);
    }
    process.exit(0);
  }
  const amount = parseEther('0.0005');
  await mined('wrap OKB', await wallet.writeContract({ address: WOKB, abi: erc20, functionName: 'deposit', value: amount }));
  await mined('approve', await wallet.writeContract({ address: WOKB, abi: erc20, functionName: 'approve', args: [vault, amount] }));
  const until = (await pub.getBlock()).timestamp + 90n;
  const lr = await send('LOCK', 'lock', [WOKB, amount, until, proof(await read('lockDigest', [account.address, WOKB, amount, until, none]), false)], await read('lockFee'));
  const id = lr.logs.filter((l) => l.address.toLowerCase() === vault.toLowerCase()).map((l) => decodeEventLog({ abi, ...l })).find((e) => e.eventName === 'Locked').args.id;
  console.log('lock id', id, 'unlocks at', until);
  await refuses('unlock before time', 'unlock', [id, account.address, amount, proof(await read('unlockDigest', [id, account.address, amount]), false)], 'NotUnlockedYet');
  const later = until + 60n;
  await send('EXTEND (ML-DSA + SLH-DSA)', 'extend', [id, later, proof(await read('extendDigest', [id, later, slh.toHex(s.publicKey)]), true)]);
  while ((await pub.getBlock()).timestamp < later) await new Promise((r) => setTimeout(r, 3000));
  const good = proof(await read('unlockDigest', [id, account.address, amount]), true);
  const garbled = { ...good, mlDsaSig: '0x' + (good.mlDsaSig[2] === '0' ? '1' : '0') + good.mlDsaSig.slice(3) };
  await refuses('unlock with a bad signature', 'unlock', [id, account.address, amount, garbled], 'BadMlDsaSignature');
  const before = await pub.readContract({ address: WOKB, abi: erc20, functionName: 'balanceOf', args: [account.address] });
  await send('UNLOCK', 'unlock', [id, account.address, amount, good]);
  const after = await pub.readContract({ address: WOKB, abi: erc20, functionName: 'balanceOf', args: [account.address] });
  if (after - before !== amount || !(await read('getLock', [id])).released) throw new Error('post-condition failed');
  console.log('released', formatEther(after - before), 'WOKB, lock marked released');
} else throw new Error('usage: deploy | e2e VAULT | seed VAULT [TOKEN...]');
