import type { ReactNode } from "react";

/** Shown wherever the vault is needed but has no address yet. The setup message in VaultConfigError is for whoever runs the site. */
export const VAULT_SOON = "New locks open when the Q-Lock vault goes live on X Layer. You can set up your token, date and key file now.";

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
  <label htmlFor={htmlFor} className="mb-2 block text-sm font-semibold text-ink-2">
    {children}
  </label>
);
