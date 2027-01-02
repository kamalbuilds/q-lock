"use client";

import { CheckCircle, Key } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { keccak256 } from "viem";
import { assertKeysFitLock, wipe, type PublicKeys, type Seeds } from "@/lib/vault/keys";
import type { LockInfo } from "@/lib/vault/read";
import { When } from "../../components/countdown";
import { keyEnding } from "../../locks/find";
import { useKeyFile } from "../key-opener";
import { Err, Missing } from "../ui";
import { plainError } from "../wallet";

/** Names a file that is not this lock's before anyone types a passphrase. */
export const checkFor = (lock: LockInfo | null) => (k: PublicKeys) => {
  if (lock && keccak256(k.mlDsa) !== lock.mlDsaPkHash) throw new Error(`This key file belongs to another lock. This one needs the key file ending in ${keyEnding(lock.mlDsaPkHash)}`);
};

/** Opens the key file the way a release would, then stops: nothing is signed, sent or kept. */
export function KeyCheck({ lock }: { lock: LockInfo }) {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // My locks links straight to it
  useEffect(() => {
    if (window.location.hash !== "#check-key") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    setShown(true);
    box.current?.scrollIntoView({ block: "center" });
  }, []);
  return (
    <div ref={box}>
      {shown ? (
        <Panel lock={lock} />
      ) : (
        <button type="button" className="btn btn-secondary mt-6 !whitespace-normal" onClick={() => setShown(true)}>
          <Key size={16} aria-hidden="true" /> Check my key still opens this
        </button>
      )}
    </div>
  );
}

function Panel({ lock }: { lock: LockInfo }) {
  const key = useKeyFile(checkFor(lock));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<number | null>(null);
  const forget = () => (setChecked(null), setError(null));

  async function check(e: FormEvent) {
    e.preventDefault();
    forget();
    setBusy(true);
    let seeds: Seeds | null = null;
    try {
      const opened = await key.open();
      seeds = opened.seeds;
      assertKeysFitLock(opened.keys, lock);
      setChecked(Math.floor(Date.now() / 1000));
    } catch (x) {
      setError(plainError(x));
    } finally {
      if (seeds) wipe(seeds);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={check} className="mt-6 max-w-xl rounded-panel bg-panel p-4 md:p-6" aria-labelledby="check-key">
      <h2 id="check-key" className="text-base font-semibold">
        Check your key
      </h2>
      <p className="mt-1 mb-4 text-ink-2">
        No wallet, no transaction, nothing stored. Look for the file ending in <span className="font-mono text-xs whitespace-nowrap">{keyEnding(lock.mlDsaPkHash)}</span>.
      </p>
      {/* an answer belongs to the file and passphrase it was given for */}
      <div onChange={forget} onDrop={forget}>
        {key.fields}
      </div>
      <Err>{error}</Err>
      <div aria-live="polite">
        {checked && !key.missing && (
          <p className="mt-4 flex items-start gap-2">
            <CheckCircle size={20} weight="fill" className="shrink-0 text-up" aria-hidden="true" />
            <span>
              <strong className="block">This file and passphrase open lock {lock.id.toString()}</strong>
              <span className="text-ink-2">
                Checked <When at={checked} />
              </span>
            </span>
          </p>
        )}
      </div>
      <button type="submit" disabled={busy || !!key.missing} data-busy={busy} aria-describedby={key.missing ? "check-missing" : undefined} className="btn btn-primary btn-lg mt-4 w-full">
        {busy ? "Checking" : "Check my key"}
      </button>
      <Missing id="check-missing">{key.missing && `${key.missing}.`}</Missing>
    </form>
  );
}
