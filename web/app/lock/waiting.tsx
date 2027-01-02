"use client";

import { ArrowSquareOut, CircleNotch, WarningCircle } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { Hex } from "viem";
import { vaultAddress } from "@/lib/vault/config";
import { finishByNonce, finishLock, type Origin } from "@/lib/vault/finish";
import { txUrl } from "../components/address";
import { publicClient } from "./wallet";

/** A lock the wallet sent and X Layer has not shown yet. */
export type Sent = { tx: Hex; what: string; /** null when the transaction was never read back: then only its hash can settle it */ origin: Origin | null };
const KEY = "qlock:sent";

/** Kept for the tab, so a reload does not offer the same lock again. */
export function useSent(): [Sent | null, (s: Sent | null) => void] {
  const [sent, setSent] = useState<Sent | null>(null);
  useEffect(() => {
    const was = sessionStorage.getItem(KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage can only be read in the browser
    if (was) setSent(JSON.parse(was) as Sent);
  }, []);
  const put = useCallback((s: Sent | null) => {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
    setSent(s);
  }, []);
  return [sent, put];
}

/** Stands in for the whole form, so there is no Lock button until the chain has answered. */
export function Waiting({ sent, onFailed, onFound }: { sent: Sent; onFailed: () => void; /** once the lock's page has taken over: the form must not wait for this lock again */ onFound: () => void }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  // Next keeps this page's state after the lock's own page opens, so what was sent is let go of on the way out
  const found = useRef(false);
  const leave = useEffectEvent(() => found.current && onFound());
  useEffect(() => () => void leave(), []);
  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    const look = async () => {
      let end = await finishLock(publicClient, sent.tx, vaultAddress());
      if (end.state === "unknown" && sent.origin) end = await finishByNonce(publicClient, sent.origin, vaultAddress());
      if (!live) return;
      if (end.state === "unknown") t = setTimeout(look, 5000);
      else if (end.state === "failed") setFailed(true);
      else {
        sessionStorage.removeItem(KEY);
        found.current = true;
        router.replace(`/lock/${end.lock.id}`);
      }
    };
    void look();
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [sent, router]);
  return (
    <section className="mx-auto max-w-xl py-6 md:py-12" aria-live="polite">
      {failed ? <WarningCircle size={32} className="text-warn" aria-hidden="true" /> : <CircleNotch size={32} weight="bold" className="text-ink-2 motion-safe:animate-spin" aria-hidden="true" />}
      <h1 className="mt-4 text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">{failed ? "Nothing was locked" : "Your lock was sent"}</h1>
      <p className="mt-2 text-base leading-6 text-ink-2">
        {failed
          ? `No lock came out of the transaction for ${sent.what}. It failed, or it was cancelled in your wallet. What you wanted to lock is still there.`
          : `X Layer has not answered this page yet about ${sent.what}. Do not lock it again. This page keeps asking and opens the lock as soon as it shows up.`}
      </p>
      {!failed && <p className="mt-3 text-base leading-6 font-semibold">Keep your key file and its passphrase. They belong to this lock.</p>}
      <div className="mt-6 flex flex-wrap gap-2">
        <a className="btn btn-secondary" href={txUrl(sent.tx)} target="_blank" rel="noopener noreferrer">
          Transaction <ArrowSquareOut size={16} aria-hidden="true" />
        </a>
        {failed && (
          <button type="button" className="btn btn-primary" onClick={onFailed}>
            Back to the form
          </button>
        )}
      </div>
    </section>
  );
}
