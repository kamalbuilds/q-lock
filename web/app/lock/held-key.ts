import { useEffect, useRef, useState } from "react";
import type { Hex } from "viem";
import { wipe, type PublicKeys, type Seeds } from "../../lib/vault/keys.ts";
import type { KeyCopy } from "./wizard-done";

/** Keys made since this page was loaded. A reload empties it, and with it every copy that only this tab had. */
const madeHere = new Set<Hex>();

/** Text pasted back into the page that made it proves nothing: it may be in the clipboard and nowhere else. name is null for pasted text. */
export const onlyPasted = (keys: PublicKeys, name: string | null) => name === null && madeHere.has(keys.mlDsa);

/** opened: the saved file was opened with its passphrase. copied and written: the developer says a copy is somewhere else, and the passphrase is on paper. */
type Held = { keys: PublicKeys; file: KeyCopy; opened: boolean; copied: boolean; written: boolean };

/**
 * The key the wizard holds while it is on screen. Next keeps a page's state when someone leaves and comes back but runs its effect
 * cleanups, so wiping the seeds there has to take every claim about them along: a key that is gone was never tested.
 */
export function useHeldKey() {
  const seeds = useRef<Seeds | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [mode, setMode] = useState<"new" | "old">("new");
  // the page was left while it held a key, which now has to come from its file
  const [left, setLeft] = useState(false);

  const drop = () => {
    if (seeds.current) wipe(seeds.current);
    seeds.current = null;
  };
  useEffect(
    () => () => {
      if (!seeds.current) return;
      drop();
      setHeld(null);
      setMode("old");
      setLeft(true);
    },
    [],
  );

  /** Takes over the keys in hand. A file opened a moment ago counts as opened; a new one has yet to be. */
  const hold = (s: Seeds, keys: PublicKeys, file: KeyCopy, opened: boolean) => {
    drop();
    if (!opened) madeHere.add(keys.mlDsa);
    seeds.current = s;
    setHeld({ keys, file, opened, copied: false, written: false });
    setLeft(false);
  };
  const mark = (done: Partial<Pick<Held, "opened" | "copied" | "written">>) => setHeld((h) => h && { ...h, ...done });

  /** Back to no key at all, for the next lock. */
  const reset = () => {
    drop();
    setHeld(null);
    setMode("new");
    setLeft(false);
  };

  return { seeds, keys: held?.keys ?? null, file: held?.file ?? null, verified: !!held?.opened, copied: !!held?.copied, written: !!held?.written, tested: !!held?.opened && held.copied && held.written, mode, setMode, left, hold, mark, drop, reset };
}
