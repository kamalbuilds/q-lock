// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {ERC165Checker} from "@openzeppelin/contracts/utils/introspection/ERC165Checker.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PQVerifier} from "./PQVerifier.sol";

interface IIdentitySBT {
    function balanceOf(address owner) external view returns (uint256);
}

/// @title PQLockVault
/// @notice Token and LP locks, ERC-20 or NFT positions, that only post-quantum keys can open. Every lock registers
/// two: ML-DSA-65 and SLH-DSA-SHA2-128s. Release needs the unlock time to pass and a signature from both. No ECDSA
/// key, including the creator's or the owner's, can move locked tokens. The owner can only set the fee for new
/// locks, up to MAX_LOCK_FEE, and record the identity SBT once.
/// @dev Locks of one token share a balance and one sending address. If a token shrinks that balance on its own, the
/// loss is split by locked amount, so a later lock can use up growth from before it. A token that limits how often or
/// how much one sender moves applies that limit to all locks of it together.
contract PQLockVault is ReentrancyGuard, Ownable2Step {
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
        bytes32 slhDsaPk;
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
    uint256 public lockFee; // in OKB, zero at launch
    address payable public feeRecipient;
    address public identitySBT;
    /// @notice What all open ERC-20 locks of a token add up to.
    mapping(address token => uint256) public owed;

    Lock[] private _locks;
    mapping(address token => uint256[] ids) private _locksByToken;
    mapping(address token => mapping(uint256 tokenId => uint256 id)) private _nftLock;

    event Locked(
        uint256 indexed id,
        address indexed token,
        address indexed creator,
        uint256 amount,
        uint64 unlockTime,
        bool isNFT,
        bytes32 mlDsaPkHash,
        bytes32 slhDsaPk
    );
    event Extended(uint256 indexed id, uint64 unlockTime);
    /// @param amount What the signed release took off the lock, or the token id of an NFT position.
    /// @param remaining What is still locked. Zero means the lock is closed.
    event Unlocked(uint256 indexed id, address indexed token, address indexed to, uint256 amount, uint256 remaining);
    event IdentitySBTSet(address sbt);
    event LockFeeSet(uint256 fee, address recipient);

    error BadUnlockTime();
    error BadRecipient();
    error BadAmount();
    error NothingReceived();
    error NothingSent();
    error UnsupportedToken();
    error Expired();
    error NotUnlockedYet();
    error AlreadyReleased();
    error WrongKey();
    error BadMlDsaSignature();
    error BadSlhDsaSignature();
    error SlhDsaRequired();
    error NotAllowed();
    error WrongFee();

    constructor(address owner_) Ownable(owner_) {}

    /// @notice Locks an ERC-20 amount, or the NFT whose id is `amount`. The signatures prove the
    /// creator holds both keys that will open the lock, and are good until `deadline`.
    function lock(address token, uint256 amount, uint64 unlockTime, uint64 deadline, Proof calldata proof)
        external
        payable
        nonReentrant
        returns (uint256 id)
    {
        if (block.timestamp > deadline) revert Expired();
        if (msg.value != lockFee) revert WrongFee();
        _checkUnlockTime(unlockTime);
        if (proof.slhDsaPk == 0) revert SlhDsaRequired();
        bytes32 mlDsaPkHash = keccak256(proof.mlDsaPk);
        _verify(lockDigest(msg.sender, token, amount, unlockTime, mlDsaPkHash, proof.slhDsaPk, deadline), proof);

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
                mlDsaPkHash: mlDsaPkHash,
                slhDsaPk: proof.slhDsaPk
            })
        );
        _locksByToken[token].push(id);
        if (isNFT) _nftLock[token][amount] = id;
        else owed[token] += received;
        emit Locked(id, token, msg.sender, received, unlockTime, isNFT, mlDsaPkHash, proof.slhDsaPk);
        if (msg.value > 0) Address.sendValue(feeRecipient, msg.value);
    }

    /// @notice Moves the unlock time later, or to PERMANENT. Anyone may submit the signed request until `deadline`.
    function extend(uint256 id, uint64 newUnlockTime, uint64 deadline, Proof calldata proof) external nonReentrant {
        Lock storage l = _open(id, deadline, proof);
        _checkUnlockTime(newUnlockTime);
        if (newUnlockTime <= l.unlockTime) revert BadUnlockTime();
        _verify(extendDigest(id, newUnlockTime, deadline), proof);

        l.unlockTime = newUnlockTime;
        emit Extended(id, newUnlockTime);
    }

    /// @notice Releases `amount` to the recipient named in the signed message, all at once or in parts, so
    /// a token with a transfer cap cannot trap a lock. An NFT leaves whole, with `amount` as its id. Anyone
    /// may submit it until `deadline`, so a lost or broken ECDSA key can neither block nor redirect a release.
    function unlock(uint256 id, address to, uint256 amount, uint64 deadline, Proof calldata proof)
        external
        nonReentrant
    {
        Lock storage l = _open(id, deadline, proof);
        if (block.timestamp < l.unlockTime || l.unlockTime == PERMANENT) revert NotUnlockedYet();
        if (to == address(0) || to == address(this)) revert BadRecipient();
        if (l.isNFT ? amount != l.amount : amount == 0 || amount > l.amount) revert BadAmount();
        _verify(unlockDigest(id, to, amount, deadline), proof);

        address token = l.token;
        uint256 remaining;
        if (l.isNFT) {
            // An id that left the vault and was locked again belongs to the newer lock only.
            if (_nftLock[token][amount] != id) revert NotAllowed();
            l.released = true;
            IERC721(token).transferFrom(address(this), to, amount);
            if (IERC721(token).ownerOf(amount) == address(this)) revert NothingSent();
        } else {
            uint256 owedBefore = owed[token];
            l.amount -= amount;
            owed[token] = owedBefore - amount;
            uint256 extra = _pushERC20(token, to, amount, owedBefore);
            if (extra > l.amount) revert BadAmount();
            l.amount -= extra;
            owed[token] -= extra;
            remaining = l.amount;
            l.released = remaining == 0;
        }
        emit Unlocked(id, token, to, amount, remaining);
    }

    /// @notice Sets the flat fee for new locks. Existing locks, extensions and releases never pay.
    function setLockFee(uint256 fee, address payable recipient) external onlyOwner {
        if (fee > MAX_LOCK_FEE || recipient == address(0)) revert NotAllowed();
        (lockFee, feeRecipient) = (fee, recipient);
        emit LockFeeSet(fee, recipient);
    }

    /// @notice Records OKX's post-quantum identity SBT once it exists. Display only, settable once, and
    /// never read by lock, extend or unlock.
    function setIdentitySBT(address sbt) external onlyOwner {
        if (identitySBT != address(0) || sbt.code.length == 0) revert NotAllowed();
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

    /// @dev Binds both keys, so neither half of a proof can be swapped.
    function lockDigest(
        address creator,
        address token,
        uint256 amount,
        uint64 unlockTime,
        bytes32 mlDsaPkHash,
        bytes32 slhDsaPk,
        uint64 deadline
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                LOCK_TAG,
                block.chainid,
                address(this),
                creator,
                token,
                amount,
                unlockTime,
                mlDsaPkHash,
                slhDsaPk,
                deadline
            )
        );
    }

    /// @dev Binds the current unlock time and amount, so every extension and every release voids older requests.
    function extendDigest(uint256 id, uint64 newUnlockTime, uint64 deadline) public view returns (bytes32) {
        Lock storage l = _locks[id];
        return keccak256(
            abi.encode(EXTEND_TAG, block.chainid, address(this), id, l.unlockTime, l.amount, newUnlockTime, deadline)
        );
    }

    /// @dev Binds the same state. What is still locked shrinks with every release, so no signature works twice.
    function unlockDigest(uint256 id, address to, uint256 amount, uint64 deadline) public view returns (bytes32) {
        Lock storage l = _locks[id];
        return keccak256(
            abi.encode(UNLOCK_TAG, block.chainid, address(this), id, l.unlockTime, l.amount, to, amount, deadline)
        );
    }

    function _pullERC20(address token, uint256 amount) private returns (uint256 received) {
        // An NFT contract that does not announce itself shares this transferFrom but has no way back out.
        // The gas cap matches ERC165Checker: wrapped native tokens burn all they get on an unknown call.
        (bool ok, bytes memory out) = token.staticcall{gas: 30_000}(abi.encodeCall(IERC721.ownerOf, (amount)));
        if (ok && out.length == 32 && uint256(bytes32(out)) == uint160(msg.sender)) revert UnsupportedToken();
        uint256 balanceBefore = IERC20(token).balanceOf(address(this));
        if (balanceBefore < owed[token]) revert UnsupportedToken(); // a new deposit must not fill an old hole
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        received = IERC20(token).balanceOf(address(this)) - balanceBefore;
        if (received > amount) received = amount; // a rebase during the transfer is not a deposit
        if (received == 0) revert NothingReceived();
    }

    /// @dev Sends `amount`, or its share of what is left when the balance fell below `owedBefore`. Returns what the
    /// token took on top, in units of the lock. The lock being released pays it, so no lock spends another's tokens.
    function _pushERC20(address token, address to, uint256 amount, uint256 owedBefore) private returns (uint256) {
        uint256 held = IERC20(token).balanceOf(address(this));
        bool short = held < owedBefore;
        IERC20(token).safeTransfer(to, short ? Math.mulDiv(amount, held, owedBefore) : amount);
        uint256 left = IERC20(token).balanceOf(address(this));
        if (left >= held) revert NothingSent();
        if (short) {
            uint256 taken = Math.mulDiv(held - left, owedBefore, held, Math.Rounding.Ceil);
            return taken > amount ? taken - amount : 0;
        }
        uint256 due = owedBefore - amount; // anything held beyond this belongs to no lock and pays first
        return left < due ? due - left : 0;
    }

    function _pullNFT(address token, uint256 tokenId) private returns (uint256) {
        if (IERC721(token).ownerOf(tokenId) != msg.sender) revert NotAllowed();
        IERC721(token).transferFrom(msg.sender, address(this), tokenId);
        if (IERC721(token).ownerOf(tokenId) != address(this)) revert NothingReceived();
        return tokenId;
    }

    function _open(uint256 id, uint64 deadline, Proof calldata proof) private view returns (Lock storage l) {
        l = _locks[id];
        if (l.released) revert AlreadyReleased();
        if (block.timestamp > deadline) revert Expired();
        if (keccak256(proof.mlDsaPk) != l.mlDsaPkHash || proof.slhDsaPk != l.slhDsaPk) revert WrongKey();
    }

    function _checkUnlockTime(uint64 t) private view {
        if (t <= block.timestamp || (t != PERMANENT && t > block.timestamp + MAX_DURATION)) revert BadUnlockTime();
    }

    function _verify(bytes32 digest, Proof calldata proof) private view {
        if (!PQVerifier.mlDsa65(proof.mlDsaPk, proof.mlDsaSig, digest)) revert BadMlDsaSignature();
        if (!PQVerifier.slhDsa128s(proof.slhDsaPk, proof.slhDsaSig, digest)) revert BadSlhDsaSignature();
    }
}
