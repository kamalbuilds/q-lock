"use client";

import { FileLock, UploadSimple } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { KeyFileError, openKeyFile, parseKeyFile } from "@/lib/vault/keyfile";
import { publicKeys, type PublicKeys, type Seeds } from "@/lib/vault/keys";
import { Err, Label } from "./ui";

export type Opened = { seeds: Seeds; keys: PublicKeys };

/** File plus passphrase in, seeds out. The passphrase is checked by decrypting, then the file's public keys are checked against the seeds. */
export function KeyOpener({ onOpen, label = "Open key file", expect }: { onOpen: (o: Opened) => void; label?: string; expect?: PublicKeys }) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    if (!file) return setError("Choose your key file first.");
    if (!pass) return setError("Type the passphrase of this key file.");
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
      const m = e instanceof KeyFileError || e instanceof Error ? e.message : "The key file could not be opened.";
      setError(m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? "" : "."));
    } finally {
      setBusy(false);
    }
  }

  const take = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setError(null);
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void open();
      }}
    >
      <label
        htmlFor={`${id}-f`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files[0]);
        }}
        className={`flex min-h-20 cursor-pointer items-center gap-4 rounded-control border border-dashed px-4 transition-colors focus-within:border-ice hover:border-ink-3 ${over ? "border-ice bg-raised" : "border-line-strong"}`}
      >
        {file ? <FileLock size={28} weight="fill" className="shrink-0 text-ice" aria-hidden="true" /> : <UploadSimple size={28} className="shrink-0 text-ink-3" aria-hidden="true" />}
        <span className="min-w-0">
          <span className="block truncate font-semibold">{file ? file.name : "Choose your key file"}</span>
          <span className="block text-sm text-ink-2">{file ? "Tap to choose another" : "Or drop it here. It starts with qlock-key."}</span>
        </span>
        <input id={`${id}-f`} type="file" accept=".json,application/json" onChange={(e) => take(e.target.files?.[0])} className="sr-only" />
      </label>
      <div>
        <Label htmlFor={`${id}-p`}>Passphrase</Label>
        <input id={`${id}-p`} type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} className="field" />
      </div>
      <Err>{error}</Err>
      <button type="submit" disabled={busy} data-busy={busy} className="btn btn-primary w-full sm:w-auto">
        {busy ? "Opening" : label}
      </button>
    </form>
  );
}
