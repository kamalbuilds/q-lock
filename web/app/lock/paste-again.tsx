"use client";

import type { Address } from "viem";
import type { Unit } from "./asset-step";

/** What was filled in before the reload. Never anything of the key. */
export type Draft = {
  account: Address | null;
  kind: "token" | "position";
  token: Address | null;
  amountText: string;
  unit: Unit;
  preset: string;
  customDate: string;
  position: { manager: Address; tokenId: string; pair: [{ address: Address; symbol: string }, { address: Address; symbol: string }] | null; hook?: boolean } | null;
};
const KEY = "qlock:draft";

/** The draft left by PasteAgain, once. */
export function takeDraft(): Draft | null {
  const was = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return was ? (JSON.parse(was) as Draft) : null;
}

/** For a key that so far is only known to be in the clipboard: empties it, reloads, and asks for the text from where it was saved. */
export function PasteAgain({ draft, onFile }: { draft: Draft; onFile: () => void }) {
  async function again() {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
    // a browser may refuse, or never answer; the reload still forgets the key
    await Promise.race([navigator.clipboard?.writeText("").catch(() => {}), new Promise((done) => setTimeout(done, 1000))]);
    window.location.reload();
  }
  return (
    <>
      <p className="max-w-xl text-base leading-6 text-ink-2">That text opens with your passphrase. It may still be only in your clipboard, though, and a clipboard is not a copy.</p>
      <p className="mt-3 max-w-xl text-base leading-6 font-semibold">Save it in a password manager or a file first. Then this page empties the clipboard, reloads, and asks you to paste it from there.</p>
      <p className="mt-3 max-w-xl text-sm leading-5 text-ink-2">Nothing is locked yet. Your coin, amount and date are kept.</p>
      <button type="button" className="btn btn-primary btn-lg mt-6 w-full" onClick={again}>
        I saved it, empty the clipboard and reload
      </button>
      <button type="button" className="link mt-3 inline-flex min-h-11 cursor-pointer items-center text-ink-2" onClick={onFile}>
        Go back, I have the file
      </button>
    </>
  );
}
