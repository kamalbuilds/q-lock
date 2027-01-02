"use client";

import { ArrowSquareOut, CheckCircle, CircleNotch, ShieldCheck, XCircle } from "@phosphor-icons/react";
import { useState } from "react";
import { askPrecompile, ML_DSA_PRECOMPILE, tampered, type SignedLock } from "@/lib/vault/onchain";
import { publicClient } from "../lock/wallet";
import { explorerUrl, shortAddress } from "./address";

/** Lets a visitor put the lock's own signature to X Layer's precompile, and a changed copy of it, from their own browser. */
export function AskChain({ signed }: { signed: SignedLock }) {
  const [state, setState] = useState<"idle" | "busy" | "failed" | { real: boolean; changed: boolean }>("idle");
  async function ask() {
    setState("busy");
    try {
      const [real, changed] = await Promise.all([askPrecompile(publicClient, signed), askPrecompile(publicClient, { ...signed, signature: tampered(signed.signature) })]);
      setState({ real, changed });
    } catch {
      setState("failed");
    }
  }
  const line = (ok: boolean, text: string, answer: string) => (
    <li className="flex items-center gap-3 py-2">
      {ok ? <CheckCircle size={20} weight="fill" className="shrink-0 text-up" aria-hidden="true" /> : <XCircle size={20} weight="fill" className="shrink-0 text-down" aria-hidden="true" />}
      <span className="min-w-0 flex-1">{text}</span>
      <span className={`font-semibold ${ok ? "text-up" : "text-down"}`}>{answer}</span>
    </li>
  );
  return (
    <div>
      <div aria-live="polite">
        {typeof state === "object" ? (
          <ul className="mb-3 divide-y divide-line">
            {line(state.real, "The signature that made this lock", state.real ? "Valid" : "Rejected")}
            {line(state.changed, "The same signature with one bit changed", state.changed ? "Valid" : "Rejected")}
          </ul>
        ) : (
          <p className="mb-3 text-ink-2">{state === "failed" ? "X Layer did not answer. Wait a few seconds and ask again." : "Your browser sends the key and the signature to X Layer's own ML-DSA-65 precompile. The chain answers, not this site."}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className="btn btn-tint" onClick={ask} disabled={state === "busy"} data-busy={state === "busy"}>
          {state === "busy" ? <CircleNotch size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : <ShieldCheck size={16} weight="fill" aria-hidden="true" />}
          {state === "busy" ? "Asking X Layer" : typeof state === "object" ? "Ask again" : "Ask X Layer to check it"}
        </button>
        <a className="hit inline-flex items-center gap-1 font-mono text-xs text-ink-3 hover:text-ink" href={explorerUrl(ML_DSA_PRECOMPILE)} target="_blank" rel="noopener noreferrer">
          {shortAddress(ML_DSA_PRECOMPILE)} <ArrowSquareOut size={12} aria-hidden="true" />
          <span className="sr-only">(the precompile, opens the explorer)</span>
        </a>
      </div>
    </div>
  );
}
