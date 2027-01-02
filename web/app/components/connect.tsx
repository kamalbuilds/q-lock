"use client";

import { ArrowSquareOut, CaretDown, Copy, LockKey, SignOut, Wallet as WalletIcon, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { plainError } from "../lock/wallet";
import { explorerUrl, shortAddress } from "./address";
import { copyText } from "./copy";
import { closeConnect, connect, disconnect, openConnect, useWalletState, type WalletOption } from "./wallet-store";

export function ConnectButton({ className = "btn btn-primary shrink-0 max-sm:!px-3", label = "Connect", full = "Connect wallet" }: { className?: string; label?: string; full?: string }) {
  return (
    <button type="button" className={className} onClick={openConnect}>
      <span className="sm:hidden">{label}</span>
      <span className="hidden sm:inline">{full}</span>
    </button>
  );
}

/** The header's wallet control: connect, or the account with its menu. */
export function Account() {
  const { wallet } = useWalletState();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const d = menu.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  if (!wallet) return <ConnectButton />;
  const item = "flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-semibold text-ink-2 hover:bg-line hover:text-ink";
  return (
    <details ref={menu} className="relative shrink-0">
      <summary className="btn btn-secondary list-none [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-up" />
        <span className="font-mono text-xs sm:hidden">{wallet.account.slice(0, 6)}</span>
        <span className="font-mono text-xs max-sm:hidden">{shortAddress(wallet.account)}</span>
        <CaretDown size={14} aria-hidden="true" />
      </summary>
      <div className="fade absolute right-0 z-30 mt-2 w-60 rounded-panel border border-line-strong bg-raised p-2 shadow-[0_12px_32px_rgb(0_0_0/0.45)]">
        <Link href="/locks" className={item} onClick={() => menu.current && (menu.current.open = false)}>
          <LockKey size={18} aria-hidden="true" /> My locks
        </Link>
        <button type="button" className={item} onClick={() => copyText(wallet.account, "Address")}>
          <Copy size={18} aria-hidden="true" /> Copy address
        </button>
        <a className={item} href={explorerUrl(wallet.account)} target="_blank" rel="noopener noreferrer">
          <ArrowSquareOut size={18} aria-hidden="true" /> View on explorer
        </a>
        <button type="button" className={item} onClick={disconnect}>
          <SignOut size={18} aria-hidden="true" /> Disconnect
        </button>
      </div>
    </details>
  );
}

const onPhone = () => /android|iphone|ipad|ipod/i.test(navigator.userAgent);
/** Opens this page inside the OKX Wallet app's browser. */
const okxDeepLink = () => `https://web3.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(location.href)}`)}`;

export function ConnectDialog() {
  const { open, options } = useWalletState();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  async function pick(o: WalletOption) {
    setError(null);
    setBusy(o.id);
    try {
      await connect(o);
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="connect-title"
      onClose={() => {
        setError(null);
        closeConnect();
      }}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      className="m-auto w-[calc(100%-32px)] max-w-sm rounded-panel border border-line-strong bg-panel p-0 text-ink max-sm:mb-4"
    >
      <div className="p-4">
        <div className="flex items-center justify-between">
          <h2 id="connect-title" className="text-xl font-bold">
            Connect a wallet
          </h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={closeConnect}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {options.length > 0 ? (
          <ul className="mt-4 grid gap-2">
            {options.map((o) => (
              <li key={o.id}>
                <button type="button" disabled={!!busy} onClick={() => pick(o)} className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-control bg-raised px-4 text-left text-base font-semibold hover:bg-line disabled:cursor-progress">
                  {o.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element -- data: URI handed over by the wallet
                    <img src={o.icon} alt="" width={28} height={28} className="rounded-chip" />
                  ) : (
                    <WalletIcon size={28} aria-hidden="true" />
                  )}
                  {o.name}
                  {busy === o.id && <span className="ml-auto text-sm text-ink-2">Check your wallet</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          open && <NoWallet />
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm leading-5 text-down">
            {error}
          </p>
        )}
        <p className="mt-4 text-sm leading-5 text-ink-2">Q-Lock runs on X Layer. Your wallet switches network for you, and connecting never moves tokens.</p>
      </div>
    </dialog>
  );
}

function NoWallet() {
  // mounted only once the dialog is open, which never happens on the server
  const phone = onPhone();
  return (
    <div className="mt-4 rounded-control bg-raised p-4">
      <p className="text-sm leading-5 text-ink-2">{phone ? "Open this page inside the OKX Wallet app to connect." : "No wallet found in this browser. Install OKX Wallet, then reload this page."}</p>
      <a
        className="btn btn-primary btn-lg mt-3 w-full"
        href="https://web3.okx.com/download"
        target={phone ? undefined : "_blank"}
        rel="noopener noreferrer"
        onClick={(e) => {
          if (phone) e.currentTarget.href = okxDeepLink();
        }}
      >
        {phone ? "Open in OKX Wallet" : "Get OKX Wallet"}
      </a>
    </div>
  );
}
