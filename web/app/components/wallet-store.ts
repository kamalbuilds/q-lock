"use client";

import { createWalletClient, custom, getAddress, toHex, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { xLayer } from "viem/chains";
import { useSyncExternalStore } from "react";
import { CHAIN_ID } from "@/lib/vault/config";

export type Wallet = { account: Address; client: WalletClient; provider: EIP1193Provider };
/** A wallet extension, as it announces itself (EIP-6963). */
export type WalletOption = { id: string; name: string; icon: string | null; provider: EIP1193Provider };
type State = { wallet: Wallet | null; options: WalletOption[]; open: boolean };

const EMPTY: State = { wallet: null, options: [], open: false };
const LAST = "qlock:wallet";
let state = EMPTY;
const subs = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};

type Announce = CustomEvent<{ info: { rdns: string; name: string; icon: string }; provider: EIP1193Provider }>;
type Injected = { okxwallet?: EIP1193Provider; ethereum?: EIP1193Provider };

const addOption = (o: WalletOption) => {
  if (state.options.some((x) => x.id === o.id || x.provider === o.provider)) return;
  // OKX Wallet is the home wallet of X Layer, so it leads
  set({ options: [...state.options, o].sort((a, b) => Number(/okx|okex/i.test(b.id)) - Number(/okx|okex/i.test(a.id))) });
};

let started = false;
function start() {
  if (started) return;
  started = true;
  const last = read();
  window.addEventListener("eip6963:announceProvider", (e) => {
    const { info, provider } = (e as Announce).detail;
    addOption({ id: info.rdns, name: info.name, icon: info.icon?.startsWith("data:image/") ? info.icon : null, provider });
    if (info.rdns === last) void resume(provider, info.rdns);
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  // wallets that only inject a global, such as older in-app browsers
  setTimeout(() => {
    const w = window as unknown as Injected;
    const inject = (id: string, name: string, provider?: EIP1193Provider) => {
      if (!provider) return;
      addOption({ id, name, icon: null, provider });
      if (id === last) void resume(provider, id);
    };
    // one that announced itself is already listed, sometimes under another provider object and always under another name
    const okx = state.options.find((o) => /okx|okex/i.test(o.id));
    if (!okx) inject("okx-injected", "OKX Wallet", w.okxwallet);
    else if (last === "okx-injected") void resume(okx.provider, okx.id);
    inject("injected", "Browser wallet", w.ethereum);
  }, 300);
}

const read = () => {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};
const remember = (id: string | null) => {
  try {
    if (id) localStorage.setItem(LAST, id);
    else localStorage.removeItem(LAST);
  } catch {
    // storage is off: the wallet simply has to be picked again next time
  }
};

const walletOf = (provider: EIP1193Provider, raw: Address): Wallet => {
  const account = getAddress(raw);
  return { account, provider, client: createWalletClient({ account, chain: xLayer, transport: custom(provider) }) };
};

const watched = new WeakSet<EIP1193Provider>();
function adopt(provider: EIP1193Provider, account: Address, id: string) {
  set({ wallet: walletOf(provider, account), open: false });
  remember(id);
  if (watched.has(provider)) return;
  watched.add(provider);
  provider.on?.("accountsChanged", (accounts) => {
    if (state.wallet?.provider !== provider) return;
    if (accounts[0]) set({ wallet: walletOf(provider, accounts[0]) });
    else disconnect();
  });
}

/** Set once the user connects or disconnects. From then on no resume, slow or late, may overrule them. */
let chosen = false;

/** Picks up a wallet used before without opening it. */
async function resume(provider: EIP1193Provider, id: string) {
  try {
    const [account] = (await provider.request({ method: "eth_accounts" })) as Address[];
    if (account && !state.wallet && !chosen) adopt(provider, account, id);
  } catch {
    // a locked wallet: the connect button is still there
  }
}

export async function ensureXLayer(p: EIP1193Provider) {
  if (Number(await p.request({ method: "eth_chainId" })) === CHAIN_ID) return;
  const chainId = toHex(CHAIN_ID);
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (e) {
    // some wallets put "unknown chain" a level down
    const code = (e as { code?: number }).code;
    if (code !== 4902 && (e as { data?: { originalError?: { code?: number } } }).data?.originalError?.code !== 4902) throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId, chainName: "X Layer", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: ["https://rpc.xlayer.tech"], blockExplorerUrls: ["https://www.oklink.com/x-layer"] }],
    });
  }
}

export async function connect(o: WalletOption) {
  chosen = true;
  const [account] = (await o.provider.request({ method: "eth_requestAccounts" })) as Address[];
  if (!account) throw new Error("The wallet did not share an account.");
  await ensureXLayer(o.provider);
  adopt(o.provider, account, o.id);
}

export const disconnect = () => {
  chosen = true;
  remember(null);
  set({ wallet: null });
};
export const openConnect = () => set({ open: true });
export const closeConnect = () => set({ open: false });

const subscribe = (f: () => void) => {
  start();
  subs.add(f);
  return () => subs.delete(f);
};
const useWalletState = () => useSyncExternalStore(subscribe, () => state, () => EMPTY);
export const useWallet = () => useWalletState().wallet;
export { useWalletState };
