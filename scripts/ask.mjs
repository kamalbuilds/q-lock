// node ask.mjs <address> <input> [<address> <input> ...]: asks X Layer's live precompiles, prints one 32-byte answer each.
// The public RPC sometimes stays silent, or refuses without an error field. Neither is an answer, so both are asked again.
const RPC = process.env.RPC_URL ?? 'https://rpc.xlayer.tech';
const ask = async (to, data) => {
  let why;
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000 * i));
    try {
      const r = await fetch(RPC, { method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }) });
      const text = await r.text();
      why = `HTTP ${r.status} ${text.slice(0, 120)}`;
      const { result } = JSON.parse(text);
      if (/^0x[0-9a-f]{64}$/i.test(result)) return result.slice(2);
    } catch (e) {
      if (e.name !== 'SyntaxError') why = e.message;
    }
  }
  throw new Error(why);
};
const args = process.argv.slice(2);
try {
  const answers = await Promise.all(args.flatMap((to, i) => (i % 2 ? [] : [ask(to, args[i + 1])])));
  process.stdout.write('0x' + answers.join(''));
} catch (e) {
  // on stdout, because forge prints every argument, 20 kB of them, in front of an error
  process.stdout.write(`X Layer RPC ${RPC} gave no answer in 5 tries, so this test says nothing about the vault. Last: ${e.message}`);
}
