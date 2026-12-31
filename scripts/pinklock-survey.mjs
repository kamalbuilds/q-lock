// Reads every PinkLock record on X Layer and reports how many are recent and still locked.
import { createPublicClient, http, parseAbi, formatUnits } from 'viem';
import { xLayer } from 'viem/chains';
import { writeFileSync } from 'node:fs';
const PINK = '0xdd6e31a046b828cbbafb939c2a394629aff8bbdc';
const abi = parseAbi([
  'function getTotalLockCount() view returns (uint256)',
  'struct L { uint256 id; address token; address owner; uint256 amount; uint256 lockDate; uint256 tgeDate; uint256 tgeBps; uint256 cycle; uint256 cycleBps; uint256 unlockedAmount; string description; }',
  'function getLockById(uint256) view returns (L)',
  'function totalSupply() view returns (uint256)', 'function symbol() view returns (string)', 'function token0() view returns (address)',
]);
const pub = createPublicClient({ chain: xLayer, transport: http('https://rpc.xlayer.tech', { retryCount: 5 }) });
const n = Number(await pub.readContract({ address: PINK, abi, functionName: 'getTotalLockCount' }));
const locks = []; let failed = 0;
for (let i = 0; i < n; i += 100) {
  const r = await pub.multicall({ contracts: Array.from({ length: Math.min(100, n - i) }, (_, k) => ({ address: PINK, abi, functionName: 'getLockById', args: [1000000n + BigInt(i + k)] })) });
  for (const x of r) x.status === 'success' ? locks.push(x.result) : failed++;
}
const now = Math.floor(Date.now() / 1000), day = 86400;
const live = locks.filter((l) => l.amount > l.unlockedAmount);
const since = (d) => locks.filter((l) => Number(l.lockDate) > now - d * day);
const uniq = (a, k) => new Set(a.map((l) => l[k].toLowerCase())).size;
console.log({ total: n, read: locks.length, failed, stillHeld: live.length, stillHeldAndNotDue: live.filter((l) => Number(l.tgeDate) > now).length });
for (const d of [1, 3, 7, 30, 90]) { const s = since(d); console.log('last', d, 'days: locks', s.length, 'tokens', uniq(s, 'token'), 'owners', uniq(s, 'owner')); }
const tokens = [...new Set(live.map((l) => l.token))];
const meta = await pub.multicall({ contracts: tokens.flatMap((t) => [{ address: t, abi, functionName: 'totalSupply' }, { address: t, abi, functionName: 'symbol' }, { address: t, abi, functionName: 'token0' }]) });
const rows = tokens.map((t, i) => {
  const s = meta[i * 3], y = meta[i * 3 + 1], isLP = meta[i * 3 + 2].status === 'success';
  const own = live.filter((l) => l.token === t), held = own.reduce((a, l) => a + l.amount - l.unlockedAmount, 0n);
  const notDue = own.filter((l) => Number(l.tgeDate) > now).reduce((a, l) => a + l.amount - l.unlockedAmount, 0n);
  const pct = (v) => (s.status === 'success' && s.result > 0n ? Number((v * 10000n) / s.result) / 100 : null);
  return { token: t, symbol: y.result ?? null, isLP, locks: own.length, pctHeld: pct(held), pctNotDue: pct(notDue), latestLock: new Date(Number(own.reduce((a, l) => (l.lockDate > a ? l.lockDate : a), 0n)) * 1000).toISOString().slice(0, 10) };
}).sort((a, b) => (b.latestLock > a.latestLock ? 1 : -1));
console.log('tokens with something still held', rows.length, 'LP', rows.filter((r) => r.isLP).length, 'at least 1% of supply locked and not due', rows.filter((r) => !r.isLP && r.pctNotDue >= 1).length);
console.table(rows.slice(0, 30));
writeFileSync(process.argv[2], JSON.stringify({ at: new Date().toISOString(), rows }, null, 1));
