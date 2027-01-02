"use client";

import { useEffect, useState } from "react";

export const POLL_MS = 30_000;

/** JSON from one of our own routes, read again every 30 seconds while the page is in front. undefined while loading, null when it failed. */
export function usePoll<T>(url: string): T | null | undefined {
  const [got, setGot] = useState<{ url: string; data: T | null } | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    const read = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(url, { signal: ac.signal });
        if (!r.ok) throw new Error(String(r.status));
        const data = (await r.json()) as T;
        setGot({ url, data });
      } catch {
        // what is already on screen stays there when a later read fails
        if (!ac.signal.aborted) setGot((g) => (g?.url === url && g.data ? g : { url, data: null }));
      }
    };
    void read();
    const t = setInterval(read, POLL_MS);
    document.addEventListener("visibilitychange", read);
    return () => {
      ac.abort();
      clearInterval(t);
      document.removeEventListener("visibilitychange", read);
    };
  }, [url]);
  return got?.url === url ? got.data : undefined;
}
