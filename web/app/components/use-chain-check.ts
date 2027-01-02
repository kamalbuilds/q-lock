"use client";

import { useEffect, useState } from "react";
import { askChain, type ChainAnswer, type SignedLock } from "@/lib/vault/onchain";
import { publicClient } from "../lock/wallet";

/** Puts a signature to X Layer's own precompiles from the visitor's browser. make runs anew for each ask, off the first paint. */
export function useChainCheck(make: () => SignedLock | Promise<SignedLock>) {
  const [first] = useState(() => make);
  const [round, setRound] = useState(0);
  const [got, setGot] = useState<{ round: number; signed: SignedLock; answer: ChainAnswer } | { round: number; answer: "failed" } | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      try {
        const signed = await first();
        const answer = await askChain(publicClient, signed);
        if (live) setGot({ round, signed, answer });
      } catch {
        if (live) setGot({ round, answer: "failed" });
      }
    }, 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [first, round]);
  const now = got?.round === round ? got : null;
  return { failed: now?.answer === "failed", done: now && now.answer !== "failed" ? (now as { signed: SignedLock; answer: ChainAnswer }) : null, again: () => setRound((r) => r + 1) };
}
