import { Eye, EyeSlash } from "@phosphor-icons/react";
import type { InputHTMLAttributes, ReactNode } from "react";

/** Shown wherever the vault is needed but has no address yet. The setup message in VaultConfigError is for whoever runs the site. */
export const VAULT_SOON = "The Q-Lock vault is not open yet.";

/** Said wherever a position in a V4 pool with a hook is shown to its owner. */
export const HOOK = "This pool has a hook: code that runs on every trade and withdrawal, and can change what comes out.";

export const Err = ({ id, children }: { id?: string; children: ReactNode }) => (
  <div aria-live="polite">
    {children ? (
      <p id={id} className="mt-2 text-sm leading-5 text-down">
        {children}
      </p>
    ) : null}
  </div>
);

export const Label = ({ htmlFor, children }: { htmlFor: string; children: ReactNode }) => (
  <label htmlFor={htmlFor} className="mb-2 block text-xs text-ink-3">
    {children}
  </label>
);

/** What still stands between a button and its act, written under it. */
export const Missing = ({ id, children }: { id: string; children: ReactNode }) =>
  children ? (
    <p id={id} className="mt-2 text-center text-sm leading-5 text-ink-2">
      {children}
    </p>
  ) : null;

/** A passphrase field. Only the one given onToggle carries the show button. */
export const PassField = ({ show, onToggle, ...input }: InputHTMLAttributes<HTMLInputElement> & { show: boolean; onToggle?: () => void }) => (
  <div className="relative">
    <input {...input} type={show ? "text" : "password"} className={`field ${onToggle ? "pr-12" : ""}`} />
    {onToggle && (
      <button type="button" className="icon-btn !absolute top-1/2 right-2 -translate-y-1/2" aria-label={show ? "Hide passphrase" : "Show passphrase"} onClick={onToggle}>
        {show ? <EyeSlash size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
      </button>
    )}
  </div>
);
