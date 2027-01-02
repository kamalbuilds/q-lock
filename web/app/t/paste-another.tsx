"use client";

/** Puts the cursor in the header's search, ready for the next address. */
export const PasteAnother = () => (
  <button type="button" className="btn btn-primary" onClick={() => document.querySelector<HTMLInputElement>("header input[role=combobox]")?.focus()}>
    Paste another
  </button>
);
