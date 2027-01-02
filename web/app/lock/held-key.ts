import { useEffect, useRef, useState } from "react";
import { wipe, type PublicKeys, type Seeds } from "../../lib/vault/keys.ts";
import type { KeyCopy } from "./wizard-done";

/** opened: the saved file was opened with its passphrase. copied: the developer says a second copy exists. */
type Held = { keys: PublicKeys; file: KeyCopy; opened: boolean; copied: boolean };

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
    seeds.current = s;
    setHeld({ keys, file, opened, copied: false });
    setLeft(false);
  };
  const mark = (done: Partial<Pick<Held, "opened" | "copied">>) => setHeld((h) => h && { ...h, ...done });

  /** Back to no key at all, for the next lock. */
  const reset = () => {
    drop();
    setHeld(null);
    setMode("new");
    setLeft(false);
  };

  return { seeds, keys: held?.keys ?? null, file: held?.file ?? null, verified: !!held?.opened, copied: !!held?.copied, tested: !!held?.opened && held.copied, mode, setMode, left, hold, mark, drop, reset };
}
