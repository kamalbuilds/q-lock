"use client";

import { ArrowRight, ClipboardText, MagnifyingGlass } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { diagnoseAddress, shortAddress } from "./address";
import { fmtPercent, fmtUsd } from "./format";
import { TokenIcon } from "./token-icon";
import { onlyOne, type Found } from "../api/search/rank";

type Hit = { address: string; symbol: string; name: string; liquidityUsd: number | null; /** 0 when no lock that counts was found, null when a locker did not answer */ lockedPercent: number | null; /** "on PinkLock until 31 Jan 2027" */ lock?: string; /** a lock that does not count, in words */ note?: string };

/** Reads like a ticker or a name rather than an address or a link. */
const isTicker = (s: string) => s.length >= 2 && s.length <= 40 && !/^0x[0-9a-f]{6}/i.test(s) && !/[/:]/.test(s);

/** Pools are searched at GeckoTerminal, which lists a new coin late: an empty answer is about the list, not the coin. */
const unlisted = (q: string) => `GeckoTerminal lists no X Layer coin called "${q}". New coins can be missing. Paste the 0x address to check it.`;

/** One field for an address, an OKX link or a ticker. Suggestions come from the board and from pools on X Layer. */
export function ScanForm({ big = false }: { big?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<(Found<Hit> & { q: string }) | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pending, start] = useTransition();
  const id = useId();

  const q = text.trim().replace(/^\$/, "");
  const searching = isTicker(q);
  useEffect(() => {
    if (!searching) return;
    const ac = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ac.signal });
        if (!r.ok) throw new Error(String(r.status));
        setFound({ q, ...((await r.json()) as Found<Hit>) });
        setActive(-1);
      } catch {
        if (!ac.signal.aborted) setError("The token list did not answer. Paste the coin's 0x address, that always works.");
      }
    }, 220);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [q, searching]);
  const answer = searching && found?.q === q ? found : null;
  const hits = answer?.tokens ?? null;
  // why the visitor has to pick: a list with holes in it, or several coins with the very ticker that was typed
  const pick = !answer
    ? null
    : answer.lockedOnly
      ? "GeckoTerminal did not answer, so only coins with a lock are listed. Paste the 0x address to be sure."
      : answer.same > answer.tokens.length
        ? `At least ${answer.same} coins are called ${q.toUpperCase()}. These have the deepest pools. Pick one by its address, or paste it.`
        : answer.same > 1
          ? `${answer.same} coins are called ${q.toUpperCase()}. Pick one by its address.`
          : null;

  // "/" jumps to the search, as on the sites traders come from
  useEffect(() => {
    const jump = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", jump);
    return () => document.removeEventListener("keydown", jump);
  }, []);

  function visit(address: string) {
    setError(null);
    setOpen(false);
    start(() => router.push(`/t/${address}`));
  }

  function go(raw: string) {
    if (hits && active >= 0 && hits[active]) return visit(hits[active].address);
    const d = diagnoseAddress(raw);
    if (d.ok) return visit(d.address);
    const one = answer && onlyOne(answer);
    if (one) return visit(one.address);
    if (hits?.length) return setOpen(true);
    // still searching: the open list says so, and an address error would hide the answer when it comes
    if (searching && found?.q !== q) return setOpen(true);
    setError(searching && found?.q === q ? unlisted(q) : d.message);
    input.current?.focus();
  }

  async function paste() {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      setText(t);
      setError(null);
      const d = diagnoseAddress(t);
      if (d.ok) visit(d.address);
      else {
        setOpen(true);
        if (!isTicker(t)) setError(d.message);
        input.current?.focus();
      }
    } catch {
      setError("The browser would not let us read your clipboard. Press and hold in the field, then paste.");
      input.current?.focus();
    }
  }

  const list = open && searching && !error;
  return (
    <form
      action="/t"
      method="get"
      role="search"
      noValidate
      className={`relative ${list || error ? "z-20" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        go(text);
      }}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      {/* the page behind steps back while results lie over it */}
      {list && <div aria-hidden="true" className="fade pointer-events-none fixed inset-0 -z-1 bg-ground/80" />}
      <label htmlFor={id} className="sr-only">
        Token address or ticker on X Layer
      </label>
      <div className="relative">
        <MagnifyingGlass size={big ? 20 : 16} className={`pointer-events-none absolute top-1/2 ${big ? "left-4" : "left-3"} -translate-y-1/2 text-ink-3`} aria-hidden="true" />
        <input
          ref={input}
          id={id}
          name="ca"
          type="text"
          value={text}
          role="combobox"
          aria-expanded={list}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={list && active >= 0 ? `${id}-${active}` : undefined}
          placeholder={big ? "Ticker or 0x address" : "Ticker or 0x..."}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          data-1p-ignore
          enterKeyHint="go"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            if (!hits?.length || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
            e.preventDefault();
            setOpen(true);
            const next = e.key === "ArrowDown" ? (active + 1) % hits.length : (active <= 0 ? hits.length : active) - 1;
            setActive(next);
            document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: "nearest" });
          }}
          className={big ? "field !min-h-13 !bg-raised !pr-28 !pl-11 text-ellipsis md:!min-h-14 md:!text-lg" : "field !min-h-11 !border-transparent !bg-raised !pr-11 !pl-9 max-sm:!text-base sm:text-sm md:!min-h-9 lg:!pr-18"}
        />
        <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-2">
          {big ? (
            <button type={text ? "submit" : "button"} onClick={text ? undefined : paste} disabled={pending} data-busy={pending} className={`btn ${text ? "btn-primary" : "btn-secondary !bg-line"} !min-h-9 md:!min-h-10`}>
              {text ? "Check" : "Paste"}
            </button>
          ) : text ? (
            <button type="submit" disabled={pending} data-busy={pending} className="icon-btn" aria-label="Check token">
              <ArrowRight size={16} weight="bold" aria-hidden="true" />
            </button>
          ) : (
            <>
              <button type="button" onClick={paste} className="icon-btn" aria-label="Paste an address">
                <ClipboardText size={16} aria-hidden="true" />
              </button>
              <kbd aria-hidden="true" className="chip font-sans text-ink-3 ring-1 ring-line-strong max-lg:hidden">
                /
              </kbd>
            </>
          )}
        </div>
      </div>
      {list && (
        <div className={`fade absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-panel border border-line-strong bg-raised shadow-[0_12px_32px_rgb(0_0_0/0.45)] ${big ? "" : "max-md:fixed max-md:inset-x-4 max-md:top-14"}`}>
          {pick && <p aria-hidden="true" className="px-4 pt-3 text-sm leading-5 font-semibold text-warn">{pick}</p>}
          <ul id={`${id}-list`} role="listbox" aria-label="Matching tokens" className="max-h-96 overflow-y-auto p-2">
            {hits?.map((t, i) => (
              <li
                key={t.address}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                // keeps focus in the field, so the click lands before the list closes
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => visit(t.address)}
                onMouseMove={() => setActive(i)}
                className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-control px-2 ${i === active ? "bg-line ring-1 ring-ice ring-inset" : ""}`}
              >
                <TokenIcon address={t.address} symbol={t.symbol} size={36} />
                <span className="min-w-24 flex-1 leading-5">
                  <span className="block truncate font-semibold">{t.symbol || t.name}</span>
                  <span className="block truncate font-mono text-xs text-ink-2">{shortAddress(t.address)}</span>
                </span>
                <span className="text-right text-xs leading-5">
                  <span className={`block font-semibold text-balance ${t.lockedPercent === 0 ? "text-ink-2" : ""}`}>{t.lockedPercent === null ? "" : t.lockedPercent === 0 ? (t.note ?? "No supply lock found") : `${fmtPercent(t.lockedPercent)} ${t.lock ?? "locked"}`}</span>
                  <span className="block text-ink-2">{fmtUsd(t.liquidityUsd)} liquidity</span>
                </span>
              </li>
            ))}
          </ul>
          {!hits && <p aria-hidden="true" className="px-4 pb-4 text-sm text-ink-2">Searching X Layer</p>}
          {hits?.length === 0 && <p aria-hidden="true" className="px-4 pb-4 text-sm leading-5 text-ink-2">{unlisted(q)}</p>}
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {list && (!hits ? "Searching X Layer" : hits.length ? `${hits.length} ${hits.length === 1 ? "token" : "tokens"} found. ${pick ?? ""}` : unlisted(q))}
      </p>
      <div aria-live="polite" className={`absolute inset-x-0 top-full z-30 ${big ? "" : "max-md:fixed max-md:inset-x-4 max-md:top-14"}`}>
        {error && (
          <p id={`${id}-err`} className="mt-2 rounded-control border border-line-strong bg-raised p-3 text-sm leading-5 text-down">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
