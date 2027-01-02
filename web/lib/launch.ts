import { getAddress, parseAbiItem, type Address, type Hex, type PublicClient } from "viem";

/** The first block where has() is true, given that it stays true from there on. Probes the same blocks whatever the head is. */
export async function firstBlock(has: (b: bigint) => Promise<boolean>, head: bigint): Promise<bigint> {
  let before = 0n; // has() is false here
  for (let step = 1n << BigInt(head.toString(2).length); step > 0n; step >>= 1n) {
    const at = before + step;
    if (at <= head && !(await has(at))) before = at;
  }
  return before + 1n;
}

const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");

/** The wallet that sent the transaction a coin was first minted in, and that transaction. Null when nothing was minted in the block its code appeared in. */
export async function findLaunch(client: PublicClient, token: Address): Promise<{ wallet: Address; tx: Hex } | null> {
  const head = await client.getBlockNumber();
  const born = await firstBlock(async (blockNumber) => !!(await client.getCode({ address: token, blockNumber })), head);
  const logs = await client.getLogs({ address: token, event: transfer, fromBlock: born, toBlock: born });
  const mint = logs.find((l) => BigInt(l.args.from ?? "0x1") === 0n);
  if (!mint) return null;
  return { wallet: getAddress((await client.getTransaction({ hash: mint.transactionHash })).from), tx: mint.transactionHash };
}
