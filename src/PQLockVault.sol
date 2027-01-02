// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {ERC165Checker} from "@openzeppelin/contracts/utils/introspection/ERC165Checker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PQVerifier} from "./PQVerifier.sol";

interface IIdentitySBT {
    function balanceOf(address owner) external view returns (uint256);
}

/// @title PQLockVault
/// @notice Token and LP locks, ERC-20 or NFT positions, that only a post-quantum key can open. Release needs the unlock time to
/// pass and an ML-DSA-65 signature from the registered key. Extended and permanent locks also need
/// SLH-DSA-SHA2-128s. No ECDSA key, including the creator's or the admin's, can move locked tokens. The
/// admin can only set the fee for new locks, up to MAX_LOCK_FEE, and record the identity SBT once.
/// @dev Locks of one token share a balance. Tokens that shrink balances on their own (negative rebases) are
/// not supported.
contract PQLockVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Lock {
        address token;
        uint64 unlockTime;
        bool released;
        bool isNFT;
        address creator;
        uint64 lockedAtBlock;
        uint256 amount; // what is still locked, or the token id of an NFT position
        bytes32 mlDsaPkHash;
        bytes32 slhDsaPk; // zero when the lock uses ML-DSA-65 only
    }

    struct Proof {
        bytes mlDsaPk;
        bytes mlDsaSig;
        bytes32 slhDsaPk;
        bytes slhDsaSig;
    }

    uint64 public constant PERMANENT = type(uint64).max;
    /// @dev Catches millisecond timestamps. PERMANENT is the only way past it.
    uint64 public constant MAX_DURATION = 36500 days;

    bytes32 private constant LOCK_TAG = keccak256("PQLockVault.lock.v1");
    bytes32 private constant EXTEND_TAG = keccak256("PQLockVault.extend.v1");
    bytes32 private constant UNLOCK_TAG = keccak256("PQLockVault.unlock.v1");

    uint256 public constant MAX_LOCK_FEE = 0.5 ether;
    address public immutable ADMIN = msg.sender;
    uint256 public lockFee; // in OKB, zero at launch
    address payable public feeRecipient;
    address public identitySBT;

    Lock[] private _locks;
    mapping(address token => uint256[] ids) private _locksByToken;
    mapping(address token => mapping(uint256 tokenId => uint256 id)) private _nftLock;

    event Locked(uint256 indexed id, address indexed token, address indexed creator, uint256 amount, uint64 unlockTime);
    event Extended(uint256 indexed id, uint64 unlockTime, bytes32 slhDsaPk);
    event Unlocked(uint256 indexed id, address indexed token, address indexed to, uint256 amount);
    event IdentitySBTSet(address sbt);
    event LockFeeSet(uint256 fee, address recipient);

    error BadUnlockTime();
    error BadRecipient();
    error BadAmount();
    error NothingReceived();
    error NotUnlockedYet();
    error AlreadyReleased();
    error WrongKey();
    error BadMlDsaSignature();
    error BadSlhDsaSignature();
    error SlhDsaRequired();
    error NotAllowed();
    error WrongFee();

    /// @notice Locks an ERC-20 amount, or the NFT whose id is `amount`. The signature proves the creator
    /// holds the key that will open the lock.
    function lock(address token, uint256 amount, uint64 unlockTime, Proof calldata proof)
        external
        payable
        nonReentrant
        returns (uint256 id)
    {
        if (msg.value != lockFee) revert WrongFee();
        _checkUnlockTime(unlockTime);
        if (unlockTime == PERMANENT && proof.slhDsaPk == 0) revert SlhDsaRequired();
        _verify(lockDigest(msg.sender, token, amount, unlockTime, proof.slhDsaPk), proof);

        bool isNFT = ERC165Checker.supportsInterface(token, type(IERC721).interfaceId);
        uint256 received = isNFT ? _pullNFT(token, amount) : _pullERC20(token, amount);

        id = _locks.length;
        _locks.push(
            Lock({
                token: token,
                unlockTime: unlockTime,
                released: false,
                isNFT: isNFT,
                creator: msg.sender,
                lockedAtBlock: uint64(block.number),
                amount: received,
                mlDsaPkHash: keccak256(proof.mlDsaPk),
                slhDsaPk: proof.slhDsaPk
            })
        );
        _locksByToken[token].push(id);
        if (isNFT) _nftLock[token][amount] = id;
        emit Locked(id, token, msg.sender, received, unlockTime);
        if (msg.value > 0) Address.sendValue(feeRecipient, msg.value);
    }

    /// @notice Moves the unlock time later, or to PERMANENT. Always needs both signatures. A lock without
    /// an SLH-DSA key gains the one supplied here. Anyone may submit the signed request.
    function extend(uint256 id, uint64 newUnlockTime, Proof calldata proof) external nonReentrant {
        Lock storage l = _open(id, proof);
        _checkUnlockTime(newUnlockTime);
        if (newUnlockTime <= l.unlockTime) revert BadUnlockTime();
        if (proof.slhDsaPk == 0) revert SlhDsaRequired();
        if (l.slhDsaPk != 0 && l.slhDsaPk != proof.slhDsaPk) revert WrongKey();
        _verify(extendDigest(id, newUnlockTime, proof.slhDsaPk), proof);

        l.unlockTime = newUnlockTime;
        l.slhDsaPk = proof.slhDsaPk;
        emit Extended(id, newUnlockTime, proof.slhDsaPk);
    }

    /// @notice Releases `amount` to the recipient named in the signed message, all at once or in parts, so
    /// a token with a transfer cap cannot trap a lock. An NFT leaves whole, with `amount` as its id. Anyone
    /// may submit it, so a lost or broken ECDSA key can neither block nor redirect a release.
    function unlock(uint256 id, address to, uint256 amount, Proof calldata proof) external nonReentrant {
        Lock storage l = _open(id, proof);
        if (block.timestamp < l.unlockTime || l.unlockTime == PERMANENT) revert NotUnlockedYet();
        if (to == address(0) || to == address(this)) revert BadRecipient();
        if (l.isNFT ? amount != l.amount : amount == 0 || amount > l.amount) revert BadAmount();
        if (l.slhDsaPk != proof.slhDsaPk) revert WrongKey();
        _verify(unlockDigest(id, to, amount), proof);

        emit Unlocked(id, l.token, to, amount);
        if (l.isNFT) {
            // An id that left the vault and was locked again belongs to the newer lock only.
            if (_nftLock[l.token][amount] != id) revert NotAllowed();
            l.released = true;
            IERC721(l.token).transferFrom(address(this), to, amount);
        } else {
            l.amount -= amount;
            uint256 extra = _pushERC20(l.token, to, amount);
            if (extra > l.amount) revert BadAmount();
            l.amount -= extra;
            l.released = l.amount == 0;
        }
    }

    /// @notice Sets the flat fee for new locks. Existing locks, extensions and releases never pay.
    function setLockFee(uint256 fee, address payable recipient) external {
        if (msg.sender != ADMIN || fee > MAX_LOCK_FEE || recipient == address(0)) revert NotAllowed();
        (lockFee, feeRecipient) = (fee, recipient);
        emit LockFeeSet(fee, recipient);
    }

    /// @notice Records OKX's post-quantum identity SBT once it exists. Display only, settable once, and
    /// never read by lock, extend or unlock.
    function setIdentitySBT(address sbt) external {
        if (msg.sender != ADMIN || identitySBT != address(0) || sbt.code.length == 0) revert NotAllowed();
        identitySBT = sbt;
        emit IdentitySBTSet(sbt);
    }

    function hasIdentitySBT(address account) external view returns (bool) {
        return identitySBT != address(0) && IIdentitySBT(identitySBT).balanceOf(account) > 0;
    }

    function lockCount() external view returns (uint256) {
        return _locks.length;
    }

    function getLock(uint256 id) external view returns (Lock memory) {
        return _locks[id];
    }

    function lockCountOf(address token) external view returns (uint256) {
        return _locksByToken[token].length;
    }

    /// @notice One page of lock ids for a token. Anyone can add dust locks, so readers should filter them.
    function locksOf(address token, uint256 offset, uint256 limit) external view returns (uint256[] memory page) {
        uint256[] storage ids = _locksByToken[token];
        uint256 left = offset < ids.length ? ids.length - offset : 0;
        page = new uint256[](left < limit ? left : limit);
        for (uint256 i; i < page.length; i++) {
            page[i] = ids[offset + i];
        }
    }

    function lockDigest(address creator, address token, uint256 amount, uint64 unlockTime, bytes32 slhDsaPk)
        public
        view
        returns (bytes32)
    {
        return
            keccak256(abi.encode(LOCK_TAG, block.chainid, address(this), creator, token, amount, unlockTime, slhDsaPk));
    }

    /// @dev Binds the current unlock time, which only ever grows, so every extension voids older signatures.
    function extendDigest(uint256 id, uint64 newUnlockTime, bytes32 slhDsaPk) public view returns (bytes32) {
        return keccak256(
            abi.encode(EXTEND_TAG, block.chainid, address(this), id, _locks[id].unlockTime, newUnlockTime, slhDsaPk)
        );
    }

    /// @dev Also binds what is still locked, which every release shrinks, so no signature works twice.
    function unlockDigest(uint256 id, address to, uint256 amount) public view returns (bytes32) {
        Lock storage l = _locks[id];
        return keccak256(abi.encode(UNLOCK_TAG, block.chainid, address(this), id, l.unlockTime, l.amount, to, amount));
    }

    function _pullERC20(address token, uint256 amount) private returns (uint256 received) {
        uint256 balanceBefore = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        received = IERC20(token).balanceOf(address(this)) - balanceBefore;
        if (received > amount) received = amount; // a rebase during the transfer is not a deposit
        if (received == 0) revert NothingReceived();
    }

    /// @dev Returns what the token took from the vault beyond `amount`. The lock being released pays it, so
    /// no lock can spend the tokens of another.
    function _pushERC20(address token, address to, uint256 amount) private returns (uint256 extra) {
        uint256 expected = IERC20(token).balanceOf(address(this)) - amount;
        IERC20(token).safeTransfer(to, amount);
        uint256 left = IERC20(token).balanceOf(address(this));
        if (left < expected) extra = expected - left;
    }

    function _pullNFT(address token, uint256 tokenId) private returns (uint256) {
        if (IERC721(token).ownerOf(tokenId) != msg.sender) revert NotAllowed();
        IERC721(token).transferFrom(msg.sender, address(this), tokenId);
        if (IERC721(token).ownerOf(tokenId) != address(this)) revert NothingReceived();
        return tokenId;
    }

    function _open(uint256 id, Proof calldata proof) private view returns (Lock storage l) {
        l = _locks[id];
        if (l.released) revert AlreadyReleased();
        if (keccak256(proof.mlDsaPk) != l.mlDsaPkHash) revert WrongKey();
    }

    function _checkUnlockTime(uint64 t) private view {
        if (t <= block.timestamp || (t != PERMANENT && t > block.timestamp + MAX_DURATION)) revert BadUnlockTime();
    }

    function _verify(bytes32 digest, Proof calldata proof) private view {
        if (!PQVerifier.mlDsa65(proof.mlDsaPk, proof.mlDsaSig, digest)) revert BadMlDsaSignature();
        if (proof.slhDsaPk != 0 && !PQVerifier.slhDsa128s(proof.slhDsaPk, proof.slhDsaSig, digest)) {
            revert BadSlhDsaSignature();
        }
    }
}
