/** The whole business model. The cap is MAX_LOCK_FEE in PQLockVault, and only lock() ever takes a fee. */
export const FeeLine = () => <>Locking is free at launch. Later each new lock pays a flat fee in OKB, which the contract caps at 0.5 OKB. Checking and releasing never carry a Q-Lock fee.</>;
