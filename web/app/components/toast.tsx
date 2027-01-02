"use client";

import { ArrowSquareOut, CheckCircle, CircleNotch, WarningCircle, X } from "@phosphor-icons/react";
import { useSyncExternalStore } from "react";

export type Toast = { id: number; kind: "pending" | "success" | "error"; title: string; text?: string; href?: string; /** a value to copy by hand: the toast then stays until dismissed */ copy?: string };

let list: Toast[] = [];
let next = 1;
const subs = new Set<() => void>();
const NOTHING: Toast[] = [];
const emit = (l: Toast[]) => {
  list = l;
  subs.forEach((f) => f());
};

export const dismiss = (id: number) => emit(list.filter((t) => t.id !== id));

/** Shows a toast, or replaces the one with the given id. Pending ones stay until replaced. */
export function toast(t: Omit<Toast, "id">, id = next++): number {
  // "Release: not done" must not sit above the next try's "Release: confirmed"
  const act = t.title.includes(": ") ? `${t.title.split(": ")[0]}: ` : null;
  emit([...list.filter((x) => x.id !== id && !(act && x.kind !== "pending" && x.title.startsWith(act))), { ...t, id }].slice(-3));
  if (t.kind !== "pending" && !t.copy)
    setTimeout(() => {
      if (list.find((x) => x.id === id)?.title === t.title) dismiss(id);
    }, t.kind === "error" ? 9000 : t.href ? 8000 : 3000);
  return id;
}

const ICON = { pending: CircleNotch, success: CheckCircle, error: WarningCircle };
const COLOR = { pending: "text-ink-2 motion-safe:animate-spin", success: "text-up", error: "text-down" };

export function Toaster() {
  const toasts = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => list,
    () => NOTHING,
  );
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-20 z-40 flex flex-col items-center gap-2 md:inset-x-auto md:right-6 md:bottom-12 md:items-end">
      {toasts.map((t) => {
        const Icon = ICON[t.kind];
        return (
          <div key={t.id} className="fade pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-panel border border-line-strong bg-raised p-3 pl-4 shadow-[0_12px_32px_rgb(0_0_0/0.45)]">
            <Icon size={20} weight={t.kind === "pending" ? "bold" : "fill"} className={`mt-0.5 shrink-0 ${COLOR[t.kind]}`} aria-hidden="true" />
            <div className="min-w-0 flex-1 text-sm leading-5">
              <p className="font-semibold">{t.title}</p>
              {t.text && <p className="text-ink-2">{t.text}</p>}
              {t.copy && <p className="mt-1 font-mono text-xs break-all select-all">{t.copy}</p>}
              {t.href && (
                <a href={t.href} target="_blank" rel="noopener noreferrer" className="link inline-flex min-h-11 items-center gap-1 font-semibold">
                  View transaction <ArrowSquareOut size={14} aria-hidden="true" />
                </a>
              )}
            </div>
            <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
