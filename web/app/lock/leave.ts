import { useEffect, useEffectEvent } from "react";
import { flushSync } from "react-dom";

/**
 * Runs when the page is left, whichever way: inside the app, where Next hides it and keeps its state, or by a full page load, where
 * the browser may freeze it whole and bring it back on Back without running any cleanup.
 */
export function useOnLeave(clear: () => void) {
  const run = useEffectEvent(clear);
  useEffect(() => {
    const hide = () => flushSync(() => run()); // the page is frozen right after this
    window.addEventListener("pagehide", hide);
    return () => {
      window.removeEventListener("pagehide", hide);
      run();
    };
  }, []);
}
