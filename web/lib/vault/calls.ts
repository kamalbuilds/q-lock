import { parseAbi, type Address } from "viem";
import { erc721Abi, vaultAbi } from "./abi.ts";
import { isAllowedNft, NftNotAllowedError, vaultAddress } from "./config.ts";
import type { Proof } from "./proof.ts";

// Parameters for viem's writeContract / simulateContract. Nothing here sends a transaction.

// without the bool: some tokens return nothing, and the allowance is read back either way
const approveAbi = parseAbi(["function approve(address spender, uint256 amount)"]);

/** Exactly this amount, never more. */
export const approveErc20Call = (p: { token: Address; amount: bigint; vault?: Address }) =>
  ({ address: p.token, abi: approveAbi, functionName: "approve", args: [p.vault ?? vaultAddress(), p.amount] }) as const;

/** Approves one position, not the whole collection. Only the Uniswap V3 and V4 position managers. */
export function approveNftCall(p: { token: Address; tokenId: bigint; vault?: Address }) {
  if (!isAllowedNft(p.token)) throw new NftNotAllowedError(`${p.token} is not a supported NFT position manager`);
  return { address: p.token, abi: erc721Abi, functionName: "approve", args: [p.vault ?? vaultAddress(), p.tokenId] } as const;
}

/** amount is the ERC-20 amount, or the token id when token is a position manager. fee is readLockFee() read just before this call: the vault takes exactly that in OKB wei. */
export const lockCall = (p: { token: Address; amount: bigint; unlockTime: bigint; deadline: bigint; proof: Proof; fee: bigint; vault?: Address }) =>
  ({ address: p.vault ?? vaultAddress(), abi: vaultAbi, functionName: "lock", args: [p.token, p.amount, p.unlockTime, p.deadline, p.proof], value: p.fee }) as const;

export const extendCall = (p: { id: bigint; newUnlockTime: bigint; deadline: bigint; proof: Proof; vault?: Address }) =>
  ({ address: p.vault ?? vaultAddress(), abi: vaultAbi, functionName: "extend", args: [p.id, p.newUnlockTime, p.deadline, p.proof] }) as const;

/** amount may be less than what is locked, to release in parts. For an NFT it is the token id. */
export const unlockCall = (p: { id: bigint; to: Address; amount: bigint; deadline: bigint; proof: Proof; vault?: Address }) =>
  ({ address: p.vault ?? vaultAddress(), abi: vaultAbi, functionName: "unlock", args: [p.id, p.to, p.amount, p.deadline, p.proof] }) as const;
