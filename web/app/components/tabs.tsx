"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

/** Words over a zone, one panel open. A panel mounts the first time it is opened and then keeps its state. */
export function Tabs({ label, tabs, side }: { label: string; tabs: { id: string; label: string; count?: number; panel: ReactNode }[]; side?: ReactNode }) {
  const [open, setOpen] = useState(tabs[0].id);
  const [seen, setSeen] = useState([tabs[0].id]);
  const id = useId();
  const go = (t: string) => {
    setOpen(t);
    setSeen((s) => (s.includes(t) ? s : [...s, t]));
  };
  function onKey(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const next = tabs[(tabs.findIndex((t) => t.id === open) + step + tabs.length) % tabs.length].id;
    go(next);
    document.getElementById(`${id}-${next}`)?.focus();
  }
  return (
    <div>
      <div className="gut flex items-center justify-between gap-4 border-b border-line">
        <div role="tablist" aria-label={label} className="tabs" onKeyDown={onKey}>
          {tabs.map((t) => (
            <button key={t.id} id={`${id}-${t.id}`} type="button" role="tab" aria-selected={open === t.id} aria-controls={`${id}-${t.id}-panel`} tabIndex={open === t.id ? 0 : -1} onClick={() => go(t.id)}>
              {t.label}
              {t.count !== undefined && <span className="ml-1 font-medium text-ink-3">{t.count}</span>}
            </button>
          ))}
        </div>
        {side}
      </div>
      {tabs.map((t) => (
        <div key={t.id} id={`${id}-${t.id}-panel`} role="tabpanel" aria-labelledby={`${id}-${t.id}`} hidden={open !== t.id}>
          {seen.includes(t.id) && t.panel}
        </div>
      ))}
    </div>
  );
}
