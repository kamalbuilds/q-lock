"use client";

import { FileLock, UploadSimple } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { filePublicKeys, openKeyFile, parseKeyFile } from "@/lib/vault/keyfile";
import { publicKeys, type PublicKeys, type Seeds } from "@/lib/vault/keys";
import { useOnLeave } from "./leave";
import { Err, Label, Missing, PassField } from "./ui";

/** file is what was opened, as it was given. name is null for pasted text, which has none. */
export type Opened = { seeds: Seeds; keys: PublicKeys; file: { name: string | null; text: string } };

const sentence = (e: unknown) => {
  const m = e instanceof Error ? e.message : "The key file could not be opened.";
  return m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? "" : ".");
};

/**
 * The fields for a key file and its passphrase, and open() to turn them into seeds. check throws when the keys are not the wanted
 * ones: it runs on the public keys the file carries in clear, so a wrong file is named before anyone types a passphrase, and again
 * on the keys rebuilt from the seeds.
 */
export function useKeyFile(check: (k: PublicKeys) => void) {
  const id = useId();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [over, setOver] = useState(false);
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [wrong, setError] = useState<string | null>(null);

  // the page's state outlives a visit, a passphrase should not
  useOnLeave(() => setPass(""));

  const look = (name: string, text: string) => {
    setFile({ name, text });
    setError(null);
    if (!text.trim()) return;
    try {
      check(filePublicKeys(parseKeyFile(text)));
    } catch (e) {
      setError(sentence(e));
    }
  };
  const take = (f: File | undefined) => {
    if (f) f.text().then((t) => look(f.name, t), () => setError("That file could not be read."));
  };

  /** Throws a sentence for the user. The passphrase stays in its field, so a declined wallet prompt does not ask for it again. */
  async function open(): Promise<Opened> {
    try {
      const text = file?.text ?? "";
      check(filePublicKeys(parseKeyFile(text)));
      const seeds = await openKeyFile(text, pass);
      const keys = publicKeys(seeds);
      check(keys);
      return { seeds, keys, file: { name: pasting ? null : (file?.name ?? null), text } };
    } catch (e) {
      throw new Error(sentence(e));
    }
  }
  const missing = !file?.text.trim() ? (pasting ? "Paste your key file" : "Choose your key file") : wrong ? "Choose the right key file" : !pass ? "Type its passphrase" : null;

  const fields = (
    <div className="space-y-4">
      {pasting ? (
        <div>
          <Label htmlFor={`${id}-t`}>Key file text</Label>
          <textarea id={`${id}-t`} className="field min-h-28 resize-y py-3 font-mono !text-xs" value={file?.text ?? ""} onChange={(e) => look("Pasted key file", e.target.value)} placeholder='{ "format": "qlock-keyfile", ...' autoComplete="off" spellCheck={false} />
        </div>
      ) : (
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
            <span className="block text-xs text-ink-3">{file ? "Tap to choose another" : "Or drop it here. Its name starts with qlock-."}</span>
          </span>
          <input id={`${id}-f`} type="file" accept=".json,.txt,application/json,text/plain" onChange={(e) => take(e.target.files?.[0])} className="sr-only" />
        </label>
      )}
      <button
        type="button"
        className="link !-mt-1 inline-flex min-h-11 cursor-pointer items-center text-sm text-ink-2"
        onClick={() => {
          setPasting(!pasting);
          setFile(null);
          setError(null);
        }}
      >
        {pasting ? "Choose a file instead" : "I saved it as text, let me paste it"}
      </button>
      <div>
        <Label htmlFor={`${id}-p`}>Passphrase</Label>
        <PassField id={`${id}-p`} autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} show={show} onToggle={() => setShow(!show)} />
      </div>
      <Err>{wrong}</Err>
    </div>
  );
  return { fields, open, missing };
}

/** The same fields with their own button: opens the file and hands over what was in it. */
export function KeyOpener({ onOpen, label, check }: { onOpen: (o: Opened) => void; label: string; check: (k: PublicKeys) => void }) {
  const { fields, open, missing } = useKeyFile(check);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const why = useId();
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          onOpen(await open());
        } catch (x) {
          setError((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {fields}
      <Err>{error}</Err>
      <button type="submit" disabled={busy || !!missing} data-busy={busy} aria-describedby={missing ? why : undefined} className="btn btn-primary btn-lg mt-4 w-full">
        {busy ? "Opening" : label}
      </button>
      <Missing id={why}>{missing && `${missing}.`}</Missing>
    </form>
  );
}
