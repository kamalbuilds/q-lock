"use client";

import { ShareNetwork } from "@phosphor-icons/react";
import { copyText } from "./copy";

/** The phone's own share sheet where there is one, the link on the clipboard everywhere else. */
export function ShareButton({ text, url, className, label }: { text: string; url: string; className: string; label?: string }) {
  async function share() {
    if (!navigator.share) return void copyText(url, "Link");
    try {
      await navigator.share({ text, url });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) await copyText(url, "Link"); // closing the sheet is not a failure
    }
  }
  return (
    <button type="button" className={className} onClick={share} aria-label={label ? undefined : "Share this page"}>
      <ShareNetwork size={16} aria-hidden="true" /> {label}
    </button>
  );
}
