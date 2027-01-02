"use client";

import { MagnifyingGlass, UploadSimple } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { VaultConfigError } from "@/lib/vault/config";
import { readAllLocks } from "@/lib/vault/read";
import { vaultOpen } from "../components/vault-note";
import { Err, Label, VAULT_SOON } from "../lock/ui";
import { noAnswer, plainError, publicClient } from "../lock/wallet";
import { matchLocks, readKeyText, readQuery, type Wanted } from "./find";
import { describeLocks, GRID, LockTiles, type Tile } from "./lock-tiles";

type Found = { state: "reading" } | { state: "done"; tiles: Tile[]; by: string } | null;

/** For the dev whose wallet is gone: the vault's record is public, so a number, a coin or the key file finds the lock. */
export function FindLock() {
  const [query, setQuery] = useState("");
  const [paste, setPaste] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [found, setFound] = useState<Found>(null);
  const [error, setError] = useState<string | null>(null);
  // a slow answer to an older search must not replace a newer one
  const latest = useRef(0);

  async function find(read: () => Wanted) {
    const mine = ++latest.current;
    setError(null);
    setFound(null);
    try {
      const wanted = read();
      setFound({ state: "reading" });
      const tiles = await describeLocks(matchLocks((await readAllLocks(publicClient)).locks, wanted).reverse());
      if (mine === latest.current) setFound({ state: "done", tiles, by: "id" in wanted ? "with that number" : "coin" in wanted ? "of that coin" : "made with that key file" });
    } catch (e) {
      if (mine !== latest.current) return;
      setFound(null);
      setError(e instanceof VaultConfigError ? VAULT_SOON : noAnswer(e) ? "X Layer did not answer. Wait a few seconds and try again." : plainError(e));
    }
  }
  const take = (f: File | undefined) => {
    if (!f) return;
    f.text().then(
      (t) => find(() => readKeyText(t)),
      () => setError("That file could not be read."),
    );
  };
  return (
    <section aria-labelledby="find" className="mt-6 rounded-panel bg-panel p-5 md:p-8">
      <h2 id="find" className="text-xl leading-6 font-bold">
        Lost that wallet?
      </h2>
      {!vaultOpen() ? (
        <p className="mt-2 text-ink-2">{VAULT_SOON} Once it is, you can find a lock here by its number, coin address or key file.</p>
      ) : (
        <>
          <p className="mt-1 text-ink-2">Find the lock here. Any wallet can send the release, and the key file is what opens it.</p>
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void find(() => readQuery(query));
              }}
            >
              <Label htmlFor="find-q">Lock number or coin address</Label>
              <div className="flex gap-2">
                <input id="find-q" className="field min-w-0 flex-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Number or 0x address" autoComplete="off" spellCheck={false} />
                <button type="submit" className="btn btn-primary !min-h-12 shrink-0">
                  <MagnifyingGlass size={16} weight="bold" aria-hidden="true" /> Find
                </button>
              </div>
            </form>
            <div>
              {paste === null ? (
                <>
                  <p className="mb-2 text-xs text-ink-3">Or your key file</p>
                  <label
                    htmlFor="find-f"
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
                    className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-control border border-dashed px-4 transition-colors focus-within:border-ice hover:border-ink-3 ${over ? "border-ice bg-raised" : "border-line-strong"}`}
                  >
                    <UploadSimple size={20} className="shrink-0 text-ink-3" aria-hidden="true" />
                    <span className="font-semibold">Drop or choose the file</span>
                    <input
                      id="find-f"
                      type="file"
                      accept=".json,application/json"
                      className="sr-only"
                      onChange={(e) => {
                        take(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void find(() => readKeyText(paste));
                  }}
                >
                  <Label htmlFor="find-t">Key file text</Label>
                  <textarea id="find-t" className="field min-h-24 resize-y py-3 font-mono !text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder='{ "format": "qlock-keyfile", ...' autoComplete="off" spellCheck={false} />
                  <button type="submit" disabled={!paste.trim()} className="btn btn-secondary mt-2">
                    Find with this key
                  </button>
                </form>
              )}
              <button type="button" className="link inline-flex min-h-11 cursor-pointer items-center text-sm text-ink-2" onClick={() => setPaste(paste === null ? "" : null)}>
                {paste === null ? "I saved it as text, let me paste it" : "Choose a file instead"}
              </button>
              <p className="text-xs text-ink-3">No passphrase needed. The file is read in your browser and is not sent anywhere.</p>
            </div>
          </div>
          <Err>{error}</Err>
          <div aria-live="polite" className={found ? "mt-6" : undefined}>
            {found?.state === "reading" && (
              <div role="status" aria-label="Looking for the lock" className={GRID}>
                <div className="skeleton h-52 !rounded-panel" />
              </div>
            )}
            {found?.state === "done" &&
              (found.tiles.length ? (
                <>
                  <p className="mb-3 font-semibold">
                    {found.tiles.length === 1 ? "1 lock" : `${found.tiles.length} locks`} {found.by}
                  </p>
                  <LockTiles tiles={found.tiles} heading="h3" />
                </>
              ) : (
                <p className="text-ink-2">No lock {found.by} in the Q-Lock vault.</p>
              ))}
          </div>
        </>
      )}
    </section>
  );
}
