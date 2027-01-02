import { getAddress, isAddress, type Address } from "viem";

export const CHAIN_ID = 196;
/** unlockTime that never opens */
export const PERMANENT = 2n ** 64n - 1n;

/**
 * NFT positions the vault accepts from this app, both read at X Layer block 79929063. V3: name() "Uniswap V3 Positions NFT-V1",
 * factory() 0x4B2ab38DBF28D31D467aA8993f6c2585981D6804. V4: name() "Uniswap v4 Positions NFT", symbol
 * "UNI-V4-POSM", supportsInterface(ERC721) true, poolManager() 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32 (has code),
 * and listed for X Layer (196) on docs.uniswap.org/contracts/v4/deployments.
 */
export const NFT_MANAGERS = {
  uniswapV3: getAddress("0x315e413A11AB0df498eF83873012430ca36638Ae"),
  uniswapV4: getAddress("0xcf1eafc6928dc385a342e7c6491d371d2871458b"),
} as const;

/** Where the two keep their pools. V3 from factory() and V4 from poolManager() on the managers above. */
export const V3_FACTORY = getAddress("0x4B2ab38DBF28D31D467aA8993f6c2585981D6804");
export const V4_POOL_MANAGER = getAddress("0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32");

export const isAllowedNft = (token: Address) => Object.values(NFT_MANAGERS).includes(getAddress(token));

/** Which Uniswap a position manager belongs to, null for any other collection the vault was given. */
export const positionKind = (manager: Address): "Uniswap V3" | "Uniswap V4" | null => {
  const m = getAddress(manager);
  return m === NFT_MANAGERS.uniswapV3 ? "Uniswap V3" : m === NFT_MANAGERS.uniswapV4 ? "Uniswap V4" : null;
};

export class VaultConfigError extends Error {}
export class NftNotAllowedError extends Error {}

/** The vault is not deployed at build time, so its address comes from the environment. */
export function vaultAddress(): Address {
  const raw = process.env.NEXT_PUBLIC_VAULT_ADDRESS;
  if (!raw) throw new VaultConfigError("NEXT_PUBLIC_VAULT_ADDRESS is not set: set it to the deployed PQLockVault address on X Layer (chain 196)");
  if (!isAddress(raw, { strict: false }) || /^0x0{40}$/i.test(raw)) {
    throw new VaultConfigError("NEXT_PUBLIC_VAULT_ADDRESS is not a valid, non-zero address");
  }
  return getAddress(raw);
}
