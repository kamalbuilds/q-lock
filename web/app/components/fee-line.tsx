/** The whole business model. The cap is MAX_LOCK_FEE in PQLockVault, and only lock() ever takes a fee. Spans, so it is valid inside a paragraph too. */
export const FeeLine = () => (
  <span className="block">
    <span className="block">Checking is free. Releasing is free. Locking is free at launch.</span>
    <span className="block">The contract never lets the fee for a new lock go above 0.5 OKB.</span>
  </span>
);
