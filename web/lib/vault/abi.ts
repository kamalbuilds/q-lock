import { parseAbi } from "viem";

export const vaultAbi = parseAbi([
  "struct Proof { bytes mlDsaPk; bytes mlDsaSig; bytes32 slhDsaPk; bytes slhDsaSig; }",
  "struct Lock { address token; uint64 unlockTime; bool released; bool isNFT; address creator; uint64 lockedAtBlock; uint256 amount; bytes32 mlDsaPkHash; bytes32 slhDsaPk; }",
  "function lock(address token, uint256 amount, uint64 unlockTime, Proof proof) payable returns (uint256 id)",
  "function extend(uint256 id, uint64 newUnlockTime, Proof proof)",
  "function unlock(uint256 id, address to, uint256 amount, Proof proof)",
  "function getLock(uint256 id) view returns (Lock)",
  "function lockFee() view returns (uint256)",
  "function lockCount() view returns (uint256)",
  "function lockCountOf(address token) view returns (uint256)",
  "function locksOf(address token, uint256 offset, uint256 limit) view returns (uint256[] page)",
  "function lockDigest(address creator, address token, uint256 amount, uint64 unlockTime, bytes32 slhDsaPk) view returns (bytes32)",
  "function extendDigest(uint256 id, uint64 newUnlockTime, bytes32 slhDsaPk) view returns (bytes32)",
  "function unlockDigest(uint256 id, address to, uint256 amount) view returns (bytes32)",
  "event Locked(uint256 indexed id, address indexed token, address indexed creator, uint256 amount, uint64 unlockTime)",
  "event Extended(uint256 indexed id, uint64 unlockTime, bytes32 slhDsaPk)",
  "event Unlocked(uint256 indexed id, address indexed token, address indexed to, uint256 amount)",
  "error BadUnlockTime()",
  "error BadRecipient()",
  "error BadAmount()",
  "error NothingReceived()",
  "error NotUnlockedYet()",
  "error AlreadyReleased()",
  "error WrongKey()",
  "error BadMlDsaSignature()",
  "error BadSlhDsaSignature()",
  "error SlhDsaRequired()",
  "error NotAllowed()",
  "error WrongFee()",
]);

export const erc721Abi = parseAbi([
  "function approve(address to, uint256 tokenId)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getApproved(uint256 tokenId) view returns (address)",
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
]);
