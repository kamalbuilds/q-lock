"use client";

import { Check, Copy } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "./toast";

export async function copyText(text: string, what: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast({ kind: "success", title: `${what} copied` });
    return true;
  } catch {
    toast({ kind: "error", title: "The browser blocked copying", text: "Press and hold the text to copy it yourself." });
    return false;
  }
}

export function CopyButton({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={`Copy ${what.toLowerCase()}`}
      onClick={async () => {
        if (!(await copyText(text, what))) return;
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={16} className="text-up" aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
    </button>
  );
}
