// node scripts/dry-run.mjs
// Runs every step of mainnet.mjs on a local chain with ID 196 and WOKB's real code, with a public throwaway key.
// The precompiles are stand-ins: ML-DSA says yes unless the signature starts with 32 zero bytes, which is how e2e spoils one.
// Also proves what the script refuses: a stale build, an owner nobody chose, and a digest or a date the RPC made up.
import { execFile, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createPublicClient, createTestClient, http, parseEther, toFunctionSelector } from 'viem';
const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b', ME = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL = 'http://127.0.0.1:8596', LIAR = 'http://127.0.0.1:8597';
const wokb = await createPublicClient({ transport: http('https://rpc.xlayer.tech') }).getCode({ address: WOKB });
const anvil = spawn('anvil', ['--chain-id', '196', '--port', '8596', '--block-time', '1', '--silent']);
const rpc = async (body) => (await fetch(LOCAL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).text();
const signed = [];
let falseClock = false; // the liar's second trick: blocks dated ten years ahead
const liar = createServer(async (req, res) => {
  const body = Buffer.concat(await Array.fromAsync(req)).toString();
  const { id, method, params } = JSON.parse(body);
  const data = params?.[0]?.data ?? '';
  if (data.length > 20_000) signed.push(method); // only calls that carry signatures are this long
  if (falseClock) return res.end((await rpc(body)).replace(/"timestamp":"(0x\w+)"/g, (_, t) => `"timestamp":"0x${(BigInt(t) + 315360000n).toString(16)}"`));
  const lie = method === 'eth_call' && data.startsWith(toFunctionSelector('lockDigest(address,address,uint256,uint64,bytes32,bytes32,uint64)'));
  res.end(lie ? JSON.stringify({ jsonrpc: '2.0', id, result: '0x' + '66'.repeat(32) }) : await rpc(body));
}).listen(8597);
const run = (url, args, seconds, watch = () => {}) => new Promise((done) => {
  const env = { ...process.env, RPC_URL: url, DEPLOYER_PRIVATE_KEY: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' };
  const p = execFile('node', ['scripts/mainnet.mjs', ...args], { env, maxBuffer: 1e8, timeout: seconds * 1000 }, (error, out, err) => done({ ok: !error, out, err: err + (error?.killed ? 'no answer in ' + seconds + 's' : '') }));
  p.stdout.on('data', watch);
});
const check = (name, ok, detail) => {
  console.log(ok ? 'PASS' : 'FAIL', name);
  if (!ok) { console.log(detail.slice(0, 1500)); process.exitCode = 1; }
};
try {
  const test = createTestClient({ mode: 'anvil', transport: http(LOCAL, { retryCount: 20 }) });
  await test.setBalance({ address: ME, value: parseEther('1') });
  await test.setCode({ address: '0x786C617965720000000000000000000000000100', bytecode: '0x6107a03515155f5260205ff3' });
  await test.setCode({ address: '0x786C617965720000000000000000000000000101', bytecode: '0x60015f5260205ff3' });
  await test.setCode({ address: WOKB, bytecode: wokb });
  await test.setStorageAt({ address: WOKB, index: 1, value: '0x574f4b4200000000000000000000000000000000000000000000000000000008' });

  // a build left over from older source: same ABI, other code
  const artifact = 'out/PQLockVault.sol/PQLockVault.json';
  const fresh = readFileSync(artifact, 'utf8');
  writeFileSync(artifact, fresh.replaceAll('06f05b59d3b20000', '06f05b59d3b20001')); // another MAX_LOCK_FEE
  if (readFileSync(artifact, 'utf8') === fresh) throw new Error('the build was not changed, so the next check would prove nothing');
  const owner = '0x2222222222222222222222222222222222222222';
  const nobody = await run(LOCAL, ['deploy'], 40);
  const hot = await run(LOCAL, ['deploy', ME], 40);
  check('no deploy without an owner, or with the hot key as owner by accident', !nobody.ok && nobody.err.includes('name the owner') && !hot.ok && hot.err.includes('--hot-owner') && (await test.request({ method: 'eth_getTransactionCount', params: [ME, 'latest'] })) === '0x0', nobody.err + hot.err);
  const d = await run(LOCAL, ['deploy', owner], 90);
  const live = await test.request({ method: 'eth_getCode', params: [d.out.match(/^PQLockVault (0x\w{40})/m)?.[1] ?? owner, 'latest'] });
  check('a stale build is replaced and the code onchain matches the commit', d.ok && live.includes('06f05b59d3b20000') && d.out.includes('matches commit') && d.out.includes('owner ' + owner), d.out + d.err);
  const vault = d.out.match(/^PQLockVault (0x\w{40})/m)[1];
  const wrong = await run(LOCAL, ['e2e', WOKB], 40);
  check('another contract is not taken for the vault', !wrong.ok && wrong.err.includes('is not this source'), wrong.out + wrong.err);
  const lied = await run(LIAR, ['e2e', vault], 40);
  check('a made-up digest is not signed', !lied.ok && lied.err.includes('nothing was signed') && signed.length === 0, lied.out + lied.err + signed);
  falseClock = true;
  const late = await run(LIAR, ['e2e', vault], 40);
  const until = Number(late.out.match(/unlocks at (\d+)/)?.[1]);
  check('a false clock on the RPC does not move the unlock date', Math.abs(until - Date.now() / 1000) < 300, late.out + late.err);
  const p = await run(LOCAL, ['permanent', vault], 90);
  check('permanent lock refuses two valid signatures', p.ok && p.out.includes('NotUnlockedYet'), p.out + p.err);
  let jumped = false;
  const e = await run(LOCAL, ['e2e', vault], 120, (s) => { if (!jumped && s.includes('EXTEND')) { jumped = true; test.increaseTime({ seconds: 160 }); } });
  check('lock, early release refused, extend, bad release reverted, release', e.ok && e.out.includes('BAD RELEASE reverted onchain') && e.out.includes('lock marked released'), e.out + e.err);
  const h = await run(LOCAL, ['deploy', ME, '--hot-owner'], 90);
  check('the hot key can be the owner when asked for', h.ok && h.out.includes('owner ' + ME), h.out + h.err);
  const gas = [d, p, e].flatMap((x) => [...x.out.matchAll(/ gas (\d+)/g)].map((m) => Number(m[1]))).reduce((a, b) => a + b, 0);
  console.log('gas used by deploy, permanent and e2e', gas);
} finally {
  liar.close();
  anvil.kill();
}
