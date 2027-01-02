import { FeeLine } from "../components/fee-line";
import { vaultOpen } from "../components/vault-note";

/** What this flow is for until the vault has an address. */
export const CLOSED = "The vault is not open yet. Make and test your key file now, and lock the day it opens.";

/** Title, sentence and fee of step 1. The page's loading state shows the same, so nothing jumps. */
export const Intro = () => (
  <div className="mb-6">
    <h1 className="text-[28px] leading-8 font-bold tracking-[-0.02em] md:text-[40px] md:leading-11">{vaultOpen() ? "Lock your supply" : "Prepare your lock"}</h1>
    <p className="mt-2 max-w-xl text-base leading-6 text-ink-2">{vaultOpen() ? "Holders get a public proof. Your key file opens the lock, so a stolen wallet does not." : CLOSED}</p>
    <p className="mt-2 max-w-xl text-sm leading-5 text-ink-3">
      <FeeLine />
    </p>
  </div>
);
