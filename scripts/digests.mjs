// Byte for byte what PQLockVault signs. Computed here so a key never signs a value an RPC returned.
import { encodeAbiParameters, keccak256, parseAbiParameters, stringToHex } from 'viem';
const tag = (name) => keccak256(stringToHex(`PQLockVault.${name}.v1`));
const hash = (types, values) => keccak256(encodeAbiParameters(parseAbiParameters(types), values));
export const lockDigest = (vault, [creator, token, amount, unlockTime, mlDsaPkHash, slhDsaPk, deadline]) =>
  hash('bytes32, uint256, address, address, address, uint256, uint64, bytes32, bytes32, uint64', [tag('lock'), 196n, vault, creator, token, amount, unlockTime, mlDsaPkHash, slhDsaPk, deadline]);
export const extendDigest = (vault, [id, newUnlockTime, deadline], { unlockTime, amount }) =>
  hash('bytes32, uint256, address, uint256, uint64, uint256, uint64, uint64', [tag('extend'), 196n, vault, id, unlockTime, amount, newUnlockTime, deadline]);
export const unlockDigest = (vault, [id, to, amount, deadline], { unlockTime, amount: locked }) =>
  hash('bytes32, uint256, address, uint256, uint64, uint256, address, uint256, uint64', [tag('unlock'), 196n, vault, id, unlockTime, locked, to, amount, deadline]);
