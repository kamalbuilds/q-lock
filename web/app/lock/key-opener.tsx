"use client";

import { useId, useState } from "react";
import { KeyFileError, openKeyFile, parseKeyFile } from "@/lib/vault/keyfile";
import { publicKeys, type PublicKeys, type Seeds } from "@/lib/vault/keys";
import { inputClass } from "./ui";

export type Opened = { seeds: Seeds; keys: PublicKeys };

/** File plus passphrase in, seeds out. The passphrase is checked by decrypting, then the file's public keys are checked against the seeds. */
export function KeyOpener({ onOpen, label = "Open key file", expect }: { onOpen: (o: Opened) => void; label?: string; expect?: PublicKeys }) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    if (!file) return setError("Choose your key file first.");
    setBusy(true);
    setError(null);
    try {
      const text = await file.text();
      parseKeyFile(text);
      const seeds = await openKeyFile(text, pass);
      const keys = publicKeys(seeds);
      if (expect && (keys.mlDsa !== expect.mlDsa || keys.slhDsa !== expect.slhDsa)) throw new Error("This file opens, but it is not the key file you just created.");
      setPass("");
      onOpen({ seeds, keys });
    } catch (e) {
      setError(e instanceof KeyFileError || e instanceof Error ? e.message : "The key file could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void open();
      }}
    >
      <div>
        <label htmlFor={`${id}-f`} className="label">
          Key file
        </label>
        <input id={`${id}-f`} type="file" accept=".json,application/json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={`mt-2 ${inputClass} cursor-pointer py-2.5 text-sm file:mr-3 file:rounded-control file:border-0 file:bg-raised file:px-3 file:py-1.5 file:font-semibold file:text-ink`} />
      </div>
      <div>
        <label htmlFor={`${id}-p`} className="label">
          Passphrase
        </label>
        <input id={`${id}-p`} type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} className={`mt-2 ${inputClass}`} />
      </div>
      <div aria-live="polite">{error && <p className="text-sm leading-5 text-unlocked">{error}</p>}</div>
      <button type="submit" disabled={busy || !file || !pass} className="btn btn-secondary w-full sm:w-auto">
        {busy ? "Opening..." : label}
      </button>
    </form>
  );
}
