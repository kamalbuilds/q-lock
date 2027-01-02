"use client";

import { CheckCircle, CircleNotch, XCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { sampleSigned } from "@/lib/vault/onchain";
import { useChainCheck } from "./use-chain-check";

const ACT = "hit cursor-pointer text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink";

const Said = ({ ok, children }: { ok: boolean; children: string }) => (
  <li className="flex items-center gap-2">
    {ok ? <CheckCircle size={18} weight="fill" className="shrink-0 text-up" aria-hidden="true" /> : <XCircle size={18} weight="fill" className="shrink-0 text-down" aria-hidden="true" />}
    {children}
  </li>
);

/** The check that guards a Q-Lock, run while the page is read, small enough to stand over the list. ML-DSA-65 only: How it works runs both. */
export function LiveCheck() {
  const { done, failed, again } = useChainCheck(sampleSigned);
  const a = done?.answer;
  return (
    <section aria-labelledby="live" className="rounded-panel bg-ice-panel px-4 py-3 md:p-5">
      <h2 id="live" className="font-semibold text-ice">
        X Layer checks post-quantum keys itself
      </h2>
      <div aria-live="polite" className="mt-1 min-h-11 text-sm leading-5 md:mt-2">
        {failed ? (
          <p className="text-ink-2">X Layer did not answer. Ask again in a few seconds.</p>
        ) : a ? (
          <ul className="grid gap-1">
            <Said ok={a.ml}>{`Sample signature from your browser: ${a.ml ? "valid" : "rejected"}`}</Said>
            <Said ok={!a.changed}>{`Same one with a bit changed: ${a.changed ? "accepted" : "rejected"}`}</Said>
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-ink-2">
            <CircleNotch size={16} className="motion-safe:animate-spin" aria-hidden="true" /> Asking about a sample key
          </p>
        )}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-ink-3">
        <span>ML-DSA-65{a && `, block ${a.block.toLocaleString("en-US")}`}</span>
        <button type="button" className={ACT} onClick={again}>
          Ask again
        </button>
        <Link href="/how" className={ACT}>
          How it works
        </Link>
      </p>
    </section>
  );
}
