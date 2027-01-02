import { BaseError, HttpRequestError, TimeoutError } from "viem";
import { NoAnswerError } from "../../lib/rpc.ts";

const VAULT_ERRORS: Record<string, string> = {
  WrongFee: "The vault's fee changed while you were signing. Try again.",
  BadUnlockTime: "The unlock date is not allowed: it must be in the future and under 100 years away, or permanent.",
  NothingReceived: "The vault received no tokens. The token may block transfers to contracts.",
  NothingSent: "The token did not move. It may be paused. Your lock is unchanged, so try again later.",
  UnsupportedToken: "This token cannot be locked.",
  Expired: "The signature ran out before the transaction was mined. Press the button again to sign a new one.",
  NotUnlockedYet: "This lock has not reached its unlock date yet.",
  AlreadyReleased: "This lock was already released.",
  WrongKey: "That key file is not the one that created this lock.",
  BadMlDsaSignature: "The signature did not verify. Check that you are using the right key file.",
  BadSlhDsaSignature: "The second signature did not verify. Check that you are using the right key file.",
  SlhDsaRequired: "A lock needs both keys.",
  BadAmount: "That takes more out than the lock holds. Some tokens charge the sender on top, so try a smaller amount.",
  BadRecipient: "That recipient is not allowed.",
  NotAllowed: "You do not own that position, or it was not approved to the vault.",
};

type Any = { code?: number; name?: string; message?: string; shortMessage?: string; cause?: unknown; data?: { errorName?: string } };

/** The error and everything it was wrapped around: viem puts the wallet's own answer a few layers down. */
function layers(e: unknown): Any[] {
  const out: Any[] = [];
  for (let x = e; x && typeof x === "object" && out.length < 10; x = (x as Any).cause) out.push(x as Any);
  return out;
}

/** True when the chain never replied, which says nothing about the address that was asked for. */
export const noAnswer = (e: unknown) => e instanceof NoAnswerError || (e instanceof BaseError && !!e.walk((x) => x instanceof HttpRequestError || x instanceof TimeoutError));

/** A sentence a person can act on, from anything a wallet or the chain throws. */
export function plainError(e: unknown): string {
  const all = layers(e);
  if (all.some((x) => x.code === 4001 || x.name === "UserRejectedRequestError")) return "You declined the request in your wallet. No transaction was sent.";
  if (all.some((x) => x.code === -32002)) return "Your wallet already has a request open. Finish it there, then try again.";
  const name = all.find((x) => x.data?.errorName)?.data?.errorName;
  if (name && VAULT_ERRORS[name]) return VAULT_ERRORS[name];
  if (all.some((x) => x.name === "InsufficientFundsError" || /insufficient funds/i.test(x.message ?? ""))) return "Not enough OKB in this wallet to pay the network fee.";
  if (noAnswer(e)) return "X Layer did not answer. Wait a few seconds and try again.";
  if (all.some((x) => x.name === "ContractFunctionRevertedError")) return "X Layer refused this transaction. The token may limit transfers or charge the sender on top: try a smaller amount. Trading in it may also not be open yet.";
  return all[0]?.shortMessage ?? all[0]?.message ?? "Something went wrong.";
}
