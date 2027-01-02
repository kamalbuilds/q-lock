import { createPublicClient, http, type Address, type PublicClient } from "viem";
import { xLayer } from "viem/chains";
import { txUrl } from "../components/address";
import { fmtAmount } from "../components/format";
import { toast } from "../components/toast";
import { ensureXLayer, type Wallet } from "../components/wallet-store";
import { noAnswer, plainError } from "./errors";

/** Reads go to the public X Layer RPC. They carry addresses and ids, never key material. */
export const publicClient: PublicClient = createPublicClient({ chain: xLayer, transport: http(process.env.NEXT_PUBLIC_XLAYER_RPC || undefined) });

export { noAnswer, plainError };

/** The wallet sent it and X Layer has not shown it to this page. It may still go through. */
class Unconfirmed extends Error {}

type Call = { address: Address; abi: unknown; functionName: string; args: readonly unknown[]; value?: bigint };

/**
 * Simulates against the chain first, so a revert is named before the wallet asks for a signature, then sends and waits for the receipt.
 * A toast follows the transaction from the wallet prompt to the receipt, on whatever page the user is by then.
 * onHash is called again when the wallet speeds it up or cancels it: the hash that counts is the last one.
 */
export async function send(w: Wallet, call: Call, label: string, onHash?: (hash: string) => void) {
  const id = toast({ kind: "pending", title: `${label}: confirm in your wallet` });
  let sent: string | undefined;
  try {
    await ensureXLayer(w.provider);
    const { request } = await publicClient.simulateContract({ account: w.account, ...call } as never);
    // wallets word this badly or not at all, and a dev with a fresh wallet hits it first
    const [gas, gasPrice, balance] = await Promise.all([publicClient.estimateContractGas({ account: w.account, ...call } as never), publicClient.getGasPrice(), publicClient.getBalance({ address: w.account })]);
    const cost = gas * gasPrice + (call.value ?? 0n);
    if (balance < cost) throw new Error(`This needs about ${fmtAmount(cost, 18)} OKB for the network and this wallet has ${fmtAmount(balance, 18)}. Send it some OKB on X Layer first.`);
    const hash = await w.client.writeContract(request as never);
    sent = hash;
    onHash?.(hash);
    toast({ kind: "pending", title: `${label}: waiting for X Layer`, href: txUrl(hash) }, id);
    let gone = false;
    const onReplaced = ({ reason, transaction }: { reason: string; transaction: { hash: string } }) => {
      sent = transaction.hash;
      onHash?.(transaction.hash);
      gone = reason !== "repriced";
    };
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 60_000, onReplaced }).catch(() => {
      // the wallet did send it, so "failed" would be a guess
      throw new Unconfirmed("The transaction was sent, but X Layer has not confirmed it to this page yet. Check it on the explorer before trying again.");
    });
    if (gone) throw new Error("This transaction was cancelled or replaced in your wallet.");
    if (receipt.status !== "success") throw new Error("The transaction was mined but failed.");
    toast({ kind: "success", title: `${label}: confirmed`, href: txUrl(receipt.transactionHash) }, id);
    return receipt;
  } catch (e) {
    toast({ kind: "error", title: `${label}: ${e instanceof Unconfirmed ? "sent, not confirmed yet" : "not done"}`, text: plainError(e), href: sent && txUrl(sent) }, id);
    throw e;
  }
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
