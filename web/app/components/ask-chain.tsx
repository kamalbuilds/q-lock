"use client";

import { ArrowSquareOut, CheckCircle, CircleNotch, XCircle } from "@phosphor-icons/react";
import { useEffect, useState, type ReactNode } from "react";
import { askChain, ML_DSA_PRECOMPILE, sampleSigned, SLH_DSA_PRECOMPILE, type ChainAnswer, type SignedLock } from "@/lib/vault/onchain";
import { publicClient } from "../lock/wallet";
import { explorerUrl, shortAddress } from "./address";

const WORDS = {
  lock: { title: "Your browser just asked X Layer to check this lock", real: "The signature that made this lock", waiting: "Checked by X Layer, not by this site" },
  release: { title: "Your browser just asked X Layer to check this release", real: "The signature that opened this lock", waiting: "Checked by X Layer, not by this site" },
  sample: { title: "Your browser just made a sample key and asked X Layer", real: "A signature from the sample key", waiting: "Making a sample key in your browser" },
};

const Where = ({ name, address }: { name: string; address: string }) => (
  <a className="hit inline-flex items-center gap-1 text-ink-2 hover:text-ink" href={explorerUrl(address)} target="_blank" rel="noopener noreferrer">
    {name} <span className="font-mono">{shortAddress(address)}</span> <ArrowSquareOut size={12} aria-hidden="true" />
    <span className="sr-only">(the check built into X Layer, opens the explorer)</span>
  </a>
);

/**
 * Puts signatures to X Layer's own precompiles from the visitor's browser, and a copy with one bit changed.
 * Without signed it makes a key on the spot and says it is a sample.
 */
export function AskChain({ signed, what = signed ? "lock" : "sample" }: { signed?: SignedLock; what?: keyof typeof WORDS }) {
  const [round, setRound] = useState(0);
  const [got, setGot] = useState<{ round: number; answer: ChainAnswer | "failed" } | null>(null);
  useEffect(() => {
    let live = true;
    // a sample is made anew each time, off the first paint: key and signature take a few milliseconds of work
    const t = setTimeout(
      () =>
        askChain(publicClient, signed ?? sampleSigned()).then(
          (answer) => live && setGot({ round, answer }),
          () => live && setGot({ round, answer: "failed" }),
        ),
      0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [signed, round]);
  const answer = got?.round === round ? got.answer : null;
  const words = WORDS[what];
  const line = (ok: boolean, text: ReactNode, said: string) => (
    <li className="flex items-center gap-3 py-2">
      {ok ? <CheckCircle size={20} weight="fill" className="shrink-0 text-up" aria-hidden="true" /> : <XCircle size={20} weight="fill" className="shrink-0 text-down" aria-hidden="true" />}
      <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-4">
        <span>{text}</span>
        <span className={`font-semibold ${ok ? "text-up" : "text-down"}`}>{said}</span>
      </span>
    </li>
  );
  const valid = (ok: boolean) => (ok ? "Valid" : "Rejected");
  return (
    <div className="rounded-control bg-ground/60 p-4">
      <h3 className="font-semibold">{answer && answer !== "failed" ? words.title : words.waiting}</h3>
      <div aria-live="polite" className={signed?.slh ? "min-h-30" : "min-h-20"}>
        {answer === null ? (
          <p className="flex items-center gap-2 py-3 text-ink-2">
            <CircleNotch size={16} className="motion-safe:animate-spin" aria-hidden="true" /> Asking X Layer
          </p>
        ) : answer === "failed" ? (
          <p className="py-3 text-ink-2">X Layer did not answer. Wait a few seconds and ask again.</p>
        ) : (
          <ul className="mt-1 divide-y divide-line">
            {line(answer.ml, answer.slh === null ? words.real : <>{words.real}, <span className="whitespace-nowrap">ML-DSA-65</span></>, valid(answer.ml))}
            {answer.slh !== null && line(answer.slh, <>Its second signature, <span className="whitespace-nowrap">SLH-DSA</span></>, valid(answer.slh))}
            {line(!answer.changed, "The same signature with one bit changed", answer.changed ? "Accepted" : "Rejected, as it should be")}
          </ul>
        )}
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs leading-5 text-ink-3">
        {answer && answer !== "failed" && <span>Block {answer.block.toLocaleString("en-US")}</span>}
        <Where name="ML-DSA-65 check" address={ML_DSA_PRECOMPILE} />
        {signed?.slh && <Where name="SLH-DSA check" address={SLH_DSA_PRECOMPILE} />}
        {answer && (
          <button type="button" className="hit cursor-pointer text-sm text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink" onClick={() => setRound(round + 1)}>
            Ask again
          </button>
        )}
      </p>
    </div>
  );
}
