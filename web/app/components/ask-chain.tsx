"use client";

import { ArrowSquareOut, CheckCircle, CircleNotch, XCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { askPrecompile, ML_DSA_PRECOMPILE, tampered, type SignedLock } from "@/lib/vault/onchain";
import { publicClient } from "../lock/wallet";
import { explorerUrl, shortAddress } from "./address";

type Answer = "busy" | "failed" | { real: boolean; changed: boolean };

/** Puts the lock's own signature, and a copy with one bit changed, to X Layer's precompile from the visitor's browser. */
export function AskChain({ signed }: { signed: SignedLock }) {
  const [round, setRound] = useState(0);
  const [got, setGot] = useState<{ round: number; answer: Answer } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([askPrecompile(publicClient, signed), askPrecompile(publicClient, { ...signed, signature: tampered(signed.signature) })]).then(
      ([real, changed]) => live && setGot({ round, answer: { real, changed } }),
      () => live && setGot({ round, answer: "failed" }),
    );
    return () => {
      live = false;
    };
  }, [signed, round]);
  const state: Answer = got?.round === round ? got.answer : "busy";
  const line = (ok: boolean, text: string, answer: string) => (
    <li className="flex items-center gap-3 py-2">
      {ok ? <CheckCircle size={20} weight="fill" className="shrink-0 text-up" aria-hidden="true" /> : <XCircle size={20} weight="fill" className="shrink-0 text-down" aria-hidden="true" />}
      <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-4">
        <span>{text}</span>
        <span className={`font-semibold ${ok ? "text-up" : "text-down"}`}>{answer}</span>
      </span>
    </li>
  );
  return (
    <div className="rounded-control bg-ground/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">{typeof state === "object" ? "Your browser just asked X Layer to check it" : "Checked by X Layer, not by this site"}</h3>
        <a className="hit inline-flex items-center gap-1 font-mono text-xs text-ink-3 hover:text-ink" href={explorerUrl(ML_DSA_PRECOMPILE)} target="_blank" rel="noopener noreferrer">
          {shortAddress(ML_DSA_PRECOMPILE)} <ArrowSquareOut size={12} aria-hidden="true" />
          <span className="sr-only">(the signature check built into X Layer, opens the explorer)</span>
        </a>
      </div>
      <div aria-live="polite" className="min-h-21">
        {typeof state === "object" ? (
          <ul className="mt-1 divide-y divide-line">
            {line(state.real, "The signature that made this lock", state.real ? "Valid" : "Rejected")}
            {line(!state.changed, "The same signature with one bit changed", state.changed ? "Accepted" : "Rejected, as it should be")}
          </ul>
        ) : state === "busy" ? (
          <p className="flex items-center gap-2 py-3 text-ink-2">
            <CircleNotch size={16} className="motion-safe:animate-spin" aria-hidden="true" /> Asking X Layer
          </p>
        ) : (
          <p className="py-3 text-ink-2">X Layer did not answer. Wait a few seconds and ask again.</p>
        )}
      </div>
      {state !== "busy" && (
        <button type="button" className="hit cursor-pointer text-sm text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink" onClick={() => setRound(round + 1)}>
          Ask again
        </button>
      )}
    </div>
  );
}
