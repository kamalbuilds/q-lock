/** The whole business model. The cap is MAX_LOCK_FEE in PQLockVault, and only lock() ever takes a fee. Spans, so it is valid inside a paragraph too. */
export const FeeLine = () => (
  <span className="block">
    <span className="block">Q-Lock takes nothing to check or release. Locking is free at launch. You pay network gas.</span>
    <span className="block">The contract never lets the fee for a new lock go above 0.5 OKB.</span>
  </span>
);
