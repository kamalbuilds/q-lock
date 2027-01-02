import { BaseError, createPublicClient, http, HttpRequestError, TimeoutError, type Address, type PublicClient } from "viem";
import { xLayer } from "viem/chains";
import { NoAnswerError } from "@/lib/rpc";
import { txUrl } from "../components/address";
import { toast } from "../components/toast";
import { ensureXLayer, type Wallet } from "../components/wallet-store";

/** Reads go to the public X Layer RPC. They carry addresses and ids, never key material. */
export const publicClient: PublicClient = createPublicClient({ chain: xLayer, transport: http(process.env.NEXT_PUBLIC_XLAYER_RPC || undefined) });

const VAULT_ERRORS: Record<string, string> = {
  WrongFee: "The vault's fee changed while you were signing. Try again.",
  BadUnlockTime: "The unlock date is not allowed: it must be in the future and under 100 years away, or permanent.",
  NothingReceived: "The vault received no tokens. The token may block transfers to contracts.",
  NotUnlockedYet: "This lock has not reached its unlock date yet.",
  AlreadyReleased: "This lock was already released.",
  WrongKey: "That key file is not the one that created this lock.",
  BadMlDsaSignature: "The signature did not verify. Check that you are using the right key file.",
  BadSlhDsaSignature: "The second signature did not verify. Check that you are using the right key file.",
  SlhDsaRequired: "A permanent lock needs both keys.",
  BadAmount: "That amount is more than what is left in the lock.",
  BadRecipient: "That recipient is not allowed.",
  NotAllowed: "You do not own that position, or it was not approved to the vault.",
};

/** A sentence a person can act on, from anything a wallet or the chain throws. */
export function plainError(e: unknown): string {
  const err = e as { code?: number; name?: string; shortMessage?: string; message?: string; walk?: (f: (x: unknown) => boolean) => { data?: { errorName?: string } } | null };
  if (err.code === 4001 || err.name === "UserRejectedRequestError") return "You declined the request in your wallet. Nothing was sent.";
  const name = err.walk?.((x) => !!(x as { data?: { errorName?: string } }).data?.errorName)?.data?.errorName;
  if (name && VAULT_ERRORS[name]) return VAULT_ERRORS[name];
  if (/insufficient funds/i.test(err.message ?? "")) return "Not enough OKB in this wallet to pay the network fee.";
  return err.shortMessage ?? err.message ?? "Something went wrong.";
}

/** True when the chain never replied, which says nothing about the address that was asked for. */
export const noAnswer = (e: unknown) => e instanceof NoAnswerError || (e instanceof BaseError && !!e.walk((x) => x instanceof HttpRequestError || x instanceof TimeoutError));

type Call = { address: Address; abi: unknown; functionName: string; args: readonly unknown[]; value?: bigint };

/**
 * Simulates against the chain first, so a revert is named before the wallet asks for a signature, then sends and waits for the receipt.
 * A toast follows the transaction from the wallet prompt to the receipt, on whatever page the user is by then.
 */
export async function send(w: Wallet, call: Call, label: string, onHash?: (hash: string) => void) {
  const id = toast({ kind: "pending", title: `${label}: confirm in your wallet` });
  let sent: string | undefined;
  try {
    await ensureXLayer(w.provider);
    const { request } = await publicClient.simulateContract({ account: w.account, ...call } as never);
    const hash = await w.client.writeContract(request as never);
    sent = hash;
    onHash?.(hash);
    toast({ kind: "pending", title: `${label}: waiting for X Layer`, href: txUrl(hash) }, id);
    const receipt = await publicClient.waitForTransactionReceipt({ hash }).catch(() => {
      // the wallet did send it, so "failed" would be a guess
      throw new Error("The transaction was sent, but X Layer has not confirmed it to this page yet. Check it on the explorer before trying again.");
    });
    if (receipt.status !== "success") throw new Error("The transaction was mined but failed.");
    toast({ kind: "success", title: `${label}: confirmed`, href: txUrl(hash) }, id);
    return receipt;
  } catch (e) {
    toast({ kind: "error", title: `${label}: not done`, text: plainError(e), href: sent && txUrl(sent) }, id);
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
