"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { diagnoseAddress } from "./address";

export function ScanForm({ defaultValue = "", compact = false, error: serverError }: { defaultValue?: string; compact?: boolean; error?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [clientError, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = useId();
  const error = clientError ?? serverError ?? null;

  function go(raw: string) {
    const d = diagnoseAddress(raw);
    if (!d.ok) {
      setError(d.message);
      input.current?.focus();
      return;
    }
    setError(null);
    start(() => router.push(`/t/${d.address}`));
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (input.current) input.current.value = text;
      go(text);
    } catch {
      setError("The browser would not let us read your clipboard. Press and hold in the field, then paste.");
      input.current?.focus();
    }
  }

  const h = compact ? "h-12" : "h-14";
  return (
    <form
      action="/t"
      method="get"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        go(input.current?.value ?? "");
      }}
    >
      <label htmlFor={id} className="sr-only">
        Token address on X Layer
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <input
            ref={input}
            id={id}
            name="ca"
            type="text"
            defaultValue={defaultValue}
            placeholder="Paste a token address, 0x..."
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : undefined}
            onChange={() => clientError && setError(null)}
            className={`${h} w-full rounded-control border bg-panel pr-20 pl-4 font-mono text-base text-ink placeholder:text-ink-3 ${error ? "border-unlocked" : "border-line-strong"} hover:border-[#52525b] focus:border-ink focus:outline-none`}
          />
          <button type="button" onClick={paste} className="absolute top-1/2 right-1.5 h-11 -translate-y-1/2 rounded-control bg-raised px-3 text-sm font-semibold text-ink hover:bg-line">
            Paste
          </button>
        </div>
        <button type="submit" disabled={pending} className={`btn btn-primary ${h} sm:min-w-36`}>
          {pending ? "Checking..." : "Check token"}
        </button>
      </div>
      <div aria-live="polite" className="min-h-6">
        {error && (
          <p id={`${id}-err`} className="mt-2 text-sm leading-5 text-unlocked">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
