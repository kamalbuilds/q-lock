import { createPublicClient, createWalletClient, custom, getAddress, http, toHex, type Address, type EIP1193Provider, type PublicClient, type WalletClient } from "viem";
import { xLayer } from "viem/chains";
import { CHAIN_ID } from "@/lib/vault/config";

/** Reads go to the public X Layer RPC. They carry addresses and ids, never key material. */
export const publicClient: PublicClient = createPublicClient({ chain: xLayer, transport: http(process.env.NEXT_PUBLIC_XLAYER_RPC || undefined) });

export const injectedProvider = (): EIP1193Provider | undefined => {
  const w = window as unknown as { okxwallet?: EIP1193Provider; ethereum?: EIP1193Provider };
  return w.okxwallet ?? w.ethereum;
};

async function ensureXLayer(p: EIP1193Provider) {
  if (Number(await p.request({ method: "eth_chainId" })) === CHAIN_ID) return;
  const chainId = toHex(CHAIN_ID);
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId, chainName: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: ["https://rpc.xlayer.tech"], blockExplorerUrls: ["https://www.oklink.com/x-layer"] }],
    });
  }
}

export type Wallet = { account: Address; client: WalletClient };

export async function connectWallet(): Promise<Wallet> {
  const provider = injectedProvider();
  if (!provider) throw new Error("No wallet found. Open this page in the OKX Wallet browser or install a wallet extension.");
  const [account] = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
  if (!account) throw new Error("The wallet did not share an account.");
  await ensureXLayer(provider);
  return { account: getAddress(account), client: createWalletClient({ account: getAddress(account), chain: xLayer, transport: custom(provider) }) };
}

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

type Call = { address: Address; abi: unknown; functionName: string; args: readonly unknown[]; value?: bigint };

/** Simulates against the chain first, so a revert is named before the wallet asks for a signature, then sends and waits for the receipt. */
export async function send(w: Wallet, call: Call) {
  const { request } = await publicClient.simulateContract({ account: w.account, ...call } as never);
  const hash = await w.client.writeContract(request as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transaction was mined but failed.");
  return receipt;
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
