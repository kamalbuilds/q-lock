// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {PQLockVault} from "../src/PQLockVault.sol";
import {PQVerifier} from "../src/PQVerifier.sol";

/// @dev Foundry's EVM has no X Layer precompiles. This one repeats what the live ones answered when the test asked
/// them, and refuses any input nobody asked about. The test asks, not this contract, so a silent RPC cannot pass for
/// a bad signature.
contract RecordedPrecompile {
    mapping(bytes32 inputHash => uint256 answerPlusOne) private answers;

    fallback(bytes calldata input) external returns (bytes memory) {
        uint256 answer = answers[keccak256(input)];
        require(answer != 0, "nobody asked the live precompile about this input");
        return abi.encode(answer - 1);
    }
}

/// @dev Accepts a signature that starts with keccak256(key, digest). Bound to key and message like a real one, so
/// tests of the vault's logic need no RPC. Tests named Live use real signatures and the answers of the real precompiles.
contract LocalPrecompile {
    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length == 64 + 7856) return abi.encode(bytes32(input[64:96]) == keccak256(input[:64]));
        bytes32 want = keccak256(abi.encodePacked(input[:1952], input[5261:]));
        return abi.encode(bytes32(input[1952:1984]) == want);
    }
}

contract Token is ERC20("Token", "TKN") {
    constructor() {
        _mint(msg.sender, 1_000_000e18);
    }
}

contract TaxToken is ERC20("Tax", "TAX") {
    constructor() {
        _mint(msg.sender, 1_000_000e18);
    }

    function _update(address from, address to, uint256 value) internal override {
        uint256 tax = from == address(0) ? 0 : value / 20;
        super._update(from, to, value - tax);
        if (tax > 0) super._update(from, address(0xdead), tax);
    }
}

/// @dev Calls back into the vault during a transfer, to count one deposit twice or to release twice.
contract ReentrantToken is ERC20("Reenter", "RE") {
    PQLockVault private vault;
    bytes private payload;
    bytes4 public innerError;

    constructor() {
        _mint(msg.sender, 1_000e18);
        _mint(address(this), 1_000e18);
    }

    function arm(PQLockVault v, bytes calldata p) external {
        (vault, payload) = (v, p);
        _approve(address(this), address(v), type(uint256).max);
    }

    function _reenter() private {
        if (payload.length > 0) {
            bytes memory p = payload;
            delete payload;
            (bool ok, bytes memory ret) = address(vault).call(p);
            if (!ok) innerError = bytes4(ret);
        }
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        _reenter();
        return super.transferFrom(from, to, value);
    }

    function transfer(address to, uint256 value) public override returns (bool) {
        _reenter();
        return super.transfer(to, value);
    }
}

/// @dev Takes 10% from the sender on top of the amount sent.
contract SurchargeToken is ERC20("Surcharge", "SUR") {
    constructor() {
        _mint(msg.sender, 1_000e18);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (from != address(0)) super._update(from, address(0xdead), value / 10);
    }
}

/// @dev Takes one unit more than it sends, like deposit tokens that round against the sender, and pays yield.
contract RoundingToken is ERC20("Rounding", "RND") {
    constructor() {
        _mint(msg.sender, 1_000e18);
    }

    function accrue(address who, uint256 value) external {
        _mint(who, value);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (from != address(0)) super._update(from, address(0), 1);
    }
}

contract RefusesOKB {}

/// @dev Refuses transfers above 40 tokens unless the sender is the exempt deployer.
contract CappedToken is ERC20("Cap", "CAP") {
    address private immutable EXEMPT = msg.sender;

    constructor() {
        _mint(msg.sender, 1_000e18);
    }

    function _update(address from, address to, uint256 value) internal override {
        require(from == address(0) || from == EXEMPT || value <= 40e18, "max tx");
        super._update(from, to, value);
    }
}

/// @dev Grows every balance held by `target` tenfold in the middle of a deposit.
contract RebasingToken is ERC20("Rebase", "RB") {
    address public target;

    constructor() {
        _mint(msg.sender, 1_000e18);
    }

    function arm(address t) external {
        target = t;
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        if (target != address(0)) _mint(target, balanceOf(target) * 9);
        return super.transferFrom(from, to, value);
    }
}

interface IPositions {
    function tokenByIndex(uint256 index) external view returns (uint256);
    function ownerOf(uint256 id) external view returns (address);
    function approve(address to, uint256 id) external;
}

interface IV4Subscribe {
    function nextTokenId() external view returns (uint256);
    function subscriber(uint256 tokenId) external view returns (address);
    function subscribe(uint256 tokenId, address subscriber, bytes calldata data) external payable;
}

/// @dev A V4 position can notify one contract about its changes. This one accepts every notice.
contract Subscriber {
    bool public left;

    function notifySubscribe(uint256, bytes calldata) external {}

    function notifyUnsubscribe(uint256) external {
        left = true;
    }
}

contract SBT is ERC721("PQ ID", "PQID") {
    function mint(address to) external {
        _mint(to, 1);
    }
}

/// @dev Reissues an id to a new holder, as expiring names do, and has a transferFrom that can do nothing.
contract ReissuedNFT is ERC721("Names", "NAME") {
    bool public inert;

    function issue(address to, uint256 id) external {
        if (_ownerOf(id) != address(0)) _burn(id);
        _mint(to, id);
    }

    function setInert(bool value) external {
        inert = value;
    }

    function transferFrom(address from, address to, uint256 id) public override {
        if (!inert) super.transferFrom(from, to, id);
    }
}

/// @dev A transfer that reports success and moves nothing while `inert`.
contract InertToken is ERC20("Inert", "INE") {
    bool public inert;

    constructor() {
        _mint(msg.sender, 1_000e18);
    }

    function setInert(bool v) external {
        inert = v;
    }

    function transfer(address to, uint256 value) public override returns (bool) {
        return inert ? true : super.transfer(to, value);
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        return inert ? true : super.transferFrom(from, to, value);
    }
}

/// @dev Like wrapped OKB: any unknown call is a deposit, which burns all gas inside a static call.
contract WrappedNative is ERC20("Wrapped", "WRAP") {
    fallback() external payable {
        _mint(msg.sender, msg.value);
    }
}

contract ShrinkingToken is ERC20("Shrink", "SHR") {
    constructor() {
        _mint(msg.sender, 1_000e18);
    }

    function cut(address who, uint256 value) external {
        _burn(who, value);
    }
}

/// @dev An ERC-721 that does not answer supportsInterface.
contract OldNFT {
    mapping(uint256 => address) public ownerOf;
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 id) external {
        ownerOf[id] = to;
        balanceOf[to]++;
    }

    function transferFrom(address from, address to, uint256 id) external {
        require(ownerOf[id] == from);
        ownerOf[id] = to;
        balanceOf[from]--;
        balanceOf[to]++;
    }
}

contract PQLockVaultTest is Test {
    PQLockVault vault;
    Token token;
    address dev = makeAddr("dev");
    address safe = makeAddr("safe");
    address stranger = makeAddr("stranger");
    uint64 unlockAt;
    bool live;
    uint256 constant AMT = 100e18;
    uint64 constant NEVER = type(uint64).max; // deadline for tests that are not about deadlines

    function setUp() public {
        _precompiles(type(LocalPrecompile).runtimeCode);
        vm.warp(1_800_000_000);
        unlockAt = uint64(block.timestamp + 30 days);
        vault = new PQLockVault(address(this));
        token = new Token();
        token.transfer(dev, 1_000e18);
        vm.prank(dev);
        token.approve(address(vault), type(uint256).max);
    }

    function _precompiles(bytes memory code) internal {
        vm.etch(PQVerifier.ML_DSA_65, code);
        vm.etch(PQVerifier.SLH_DSA_128S, code);
    }

    function _goLive() internal {
        live = true;
        _precompiles(type(RecordedPrecompile).runtimeCode);
    }

    /// @dev Asks X Layer about both signatures and records the answers.
    function _ask(bytes32 digest, PQLockVault.Proof memory p) internal {
        bytes memory ml = abi.encodePacked(p.mlDsaPk, p.mlDsaSig, digest);
        bytes memory slh = abi.encodePacked(p.slhDsaPk, digest, p.slhDsaSig);
        string[] memory c = new string[](6);
        (c[0], c[1]) = ("node", "scripts/ask.mjs");
        (c[2], c[3]) = (vm.toString(PQVerifier.ML_DSA_65), vm.toString(ml));
        (c[4], c[5]) = (vm.toString(PQVerifier.SLH_DSA_128S), vm.toString(slh));
        bytes memory out = vm.ffi(c);
        require(out.length == 64, string(out));
        (uint256 a, uint256 b) = abi.decode(out, (uint256, uint256));
        vm.store(PQVerifier.ML_DSA_65, keccak256(abi.encode(keccak256(ml), 0)), bytes32(a + 1));
        vm.store(PQVerifier.SLH_DSA_128S, keccak256(abi.encode(keccak256(slh), 0)), bytes32(b + 1));
    }

    function _sign(uint8 seed, bytes32 digest) internal returns (PQLockVault.Proof memory p) {
        if (live) {
            string[] memory c = new string[](5);
            (c[0], c[1], c[2], c[3], c[4]) = ("node", "scripts/sign.mjs", vm.toString(seed), vm.toString(digest), "1");
            (p.mlDsaPk, p.mlDsaSig, p.slhDsaPk, p.slhDsaSig) = abi.decode(vm.ffi(c), (bytes, bytes, bytes32, bytes));
            if (digest != 0) _ask(digest, p); // zero means only the keys are wanted
            return p;
        }
        bytes memory pk = new bytes(1952);
        pk[0] = bytes1(seed);
        bytes32 slhPk = bytes32(uint256(seed));
        p = PQLockVault.Proof(
            pk,
            bytes.concat(keccak256(abi.encodePacked(pk, digest)), new bytes(3277)),
            slhPk,
            bytes.concat(keccak256(abi.encodePacked(slhPk, digest)), new bytes(7824))
        );
    }

    function _signLock(uint8 seed, address who, address t, uint256 amount, uint64 until)
        internal
        returns (PQLockVault.Proof memory)
    {
        return _signLock(seed, who, t, amount, until, NEVER);
    }

    function _signLock(uint8 seed, address who, address t, uint256 amount, uint64 until, uint64 deadline)
        internal
        returns (PQLockVault.Proof memory)
    {
        PQLockVault.Proof memory k = _sign(seed, 0);
        return _sign(seed, vault.lockDigest(who, t, amount, until, keccak256(k.mlDsaPk), k.slhDsaPk, deadline));
    }

    function _lockBy(address who, address t, uint256 amount, uint64 until, uint8 seed) internal returns (uint256) {
        PQLockVault.Proof memory p = _signLock(seed, who, t, amount, until);
        vm.prank(who);
        return vault.lock(t, amount, until, NEVER, p);
    }

    function _lock(uint64 until) internal returns (uint256) {
        return _lockBy(dev, address(token), AMT, until, 1);
    }

    /// @dev Locks tokens this contract holds, after approving the vault.
    function _own(ERC20 t, uint256 amount, uint8 seed) internal returns (uint256) {
        t.approve(address(vault), type(uint256).max);
        return _lockBy(address(this), address(t), amount, unlockAt, seed);
    }

    function _signUnlock(uint8 seed, uint256 id, address to, uint256 amount)
        internal
        returns (PQLockVault.Proof memory)
    {
        return _sign(seed, vault.unlockDigest(id, to, amount, NEVER));
    }

    function _release(uint8 seed, uint256 id, address to, uint256 amount) internal {
        vault.unlock(id, to, amount, NEVER, _signUnlock(seed, id, to, amount));
    }

    function _refused(bytes4 why, uint256 id, address to, uint256 amount, PQLockVault.Proof memory p) internal {
        vm.expectRevert(why);
        vault.unlock(id, to, amount, NEVER, p);
    }

    // ---- real signatures, real precompiles

    function test_Live_LockThenUnlockWithPQSignatures() public {
        _goLive();
        uint256 id = _lock(unlockAt);
        assertEq(token.balanceOf(address(vault)), AMT);
        assertEq(vault.getLock(id).creator, dev);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _signUnlock(1, id, safe, AMT);
        vm.prank(makeAddr("relayer"));
        vault.unlock(id, safe, AMT, NEVER, p);
        assertEq(token.balanceOf(safe), AMT);
        assertTrue(vault.getLock(id).released);
        _refused(PQLockVault.AlreadyReleased.selector, id, safe, AMT, p);
    }

    function test_Live_RejectsBadSignatures() public {
        _goLive();
        uint256 id = _lock(unlockAt);
        vm.warp(unlockAt);
        bytes32 digest = vault.unlockDigest(id, dev, AMT, NEVER);
        PQLockVault.Proof memory good = _sign(1, digest);
        PQLockVault.Proof memory p = abi.decode(abi.encode(good), (PQLockVault.Proof));
        p.mlDsaSig[100] ^= 0x01;
        _ask(digest, p);
        vm.prank(dev); // the creator's ECDSA key gets no special treatment
        _refused(PQLockVault.BadMlDsaSignature.selector, id, dev, AMT, p);
        p.mlDsaSig = good.mlDsaSig;
        p.slhDsaSig[100] ^= 0x01;
        _ask(digest, p);
        _refused(PQLockVault.BadSlhDsaSignature.selector, id, dev, AMT, p);
        _ask(vault.unlockDigest(id, safe, AMT, NEVER), good);
        _refused(PQLockVault.BadMlDsaSignature.selector, id, safe, AMT, good); // redirecting the payout
        vault.unlock(id, dev, AMT, NEVER, good);
    }

    function test_Live_ExtendWithPQSignatures() public {
        _goLive();
        uint256 id = _lock(unlockAt);
        uint64 later = unlockAt + 30 days;
        bytes32 digest = vault.extendDigest(id, later, NEVER);
        PQLockVault.Proof memory p = _sign(1, digest);
        bytes1 b = p.slhDsaSig[100];
        p.slhDsaSig[100] = b ^ 0x01;
        _ask(digest, p);
        vm.expectRevert(PQLockVault.BadSlhDsaSignature.selector);
        vault.extend(id, later, NEVER, p);
        p.slhDsaSig[100] = b;
        vault.extend(id, later, NEVER, p);
        assertEq(vault.getLock(id).unlockTime, later);
    }

    // ---- who can open a lock, and when

    function test_RejectsUnlockBeforeTime() public {
        uint256 id = _lock(unlockAt);
        vm.warp(unlockAt - 1);
        _refused(PQLockVault.NotUnlockedYet.selector, id, dev, AMT, _signUnlock(1, id, dev, AMT));
    }

    function test_BothSignaturesAndBothKeysAreNeeded() public {
        uint256 id = _lock(unlockAt);
        vm.warp(unlockAt);
        PQLockVault.Proof memory good = _signUnlock(1, id, dev, AMT);
        PQLockVault.Proof memory other = _signUnlock(2, id, dev, AMT);
        bytes memory none = new bytes(3309);
        PQLockVault.Proof memory p = PQLockVault.Proof(good.mlDsaPk, none, good.slhDsaPk, good.slhDsaSig);
        _refused(PQLockVault.BadMlDsaSignature.selector, id, dev, AMT, p);
        p = PQLockVault.Proof(good.mlDsaPk, good.mlDsaSig, good.slhDsaPk, new bytes(7856));
        _refused(PQLockVault.BadSlhDsaSignature.selector, id, dev, AMT, p);
        p = PQLockVault.Proof(other.mlDsaPk, other.mlDsaSig, good.slhDsaPk, good.slhDsaSig);
        _refused(PQLockVault.WrongKey.selector, id, dev, AMT, p);
        p = PQLockVault.Proof(good.mlDsaPk, good.mlDsaSig, other.slhDsaPk, other.slhDsaSig);
        _refused(PQLockVault.WrongKey.selector, id, dev, AMT, p);
        _refused(PQLockVault.BadMlDsaSignature.selector, id, safe, AMT, good); // redirecting the payout
        vault.unlock(id, dev, AMT, NEVER, good);
    }

    function test_SignatureForOneLockDoesNotOpenAnother() public {
        uint256 a = _lock(unlockAt);
        uint256 b = _lock(unlockAt);
        vm.warp(unlockAt);
        _refused(PQLockVault.BadMlDsaSignature.selector, b, dev, AMT, _signUnlock(1, a, dev, AMT));
    }

    /// @dev Same key, same lock id, same terms: only the vault address or the chain differs.
    function test_SignatureIsBoundToVaultAndChain() public {
        uint256 id = _lock(unlockAt);
        PQLockVault first = vault;
        vault = new PQLockVault(address(this));
        vm.prank(dev);
        token.approve(address(vault), type(uint256).max);
        assertEq(_lock(unlockAt), id);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _sign(1, first.unlockDigest(id, safe, AMT, NEVER));
        _refused(PQLockVault.BadMlDsaSignature.selector, id, safe, AMT, p);
        uint256 home = block.chainid;
        vm.chainId(1952);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        first.unlock(id, safe, AMT, NEVER, p);
        vm.chainId(home);
        first.unlock(id, safe, AMT, NEVER, p);
        assertEq(token.balanceOf(safe), AMT);
    }

    function test_LockNeedsProofOfBothKeys() public {
        PQLockVault.Proof memory wrong = _sign(1, keccak256("other"));
        PQLockVault.Proof memory p = _signLock(1, dev, address(token), AMT, unlockAt);
        vm.startPrank(dev);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.lock(address(token), AMT, unlockAt, NEVER, wrong);
        bytes memory good = p.slhDsaSig;
        p.slhDsaSig = wrong.slhDsaSig;
        vm.expectRevert(PQLockVault.BadSlhDsaSignature.selector);
        vault.lock(address(token), AMT, unlockAt, NEVER, p);
        p.slhDsaSig = good;
        vault.lock(address(token), AMT, unlockAt, NEVER, p);
    }

    /// @dev Whoever builds the creator's transaction swaps in an ML-DSA key of their own, with a valid signature.
    function test_MlDsaKeyCannotBeSwappedAtLockTime() public {
        PQLockVault.Proof memory p = _signLock(1, dev, address(token), AMT, unlockAt);
        bytes32 otherHash = keccak256(_sign(2, 0).mlDsaPk);
        PQLockVault.Proof memory other =
            _sign(2, vault.lockDigest(dev, address(token), AMT, unlockAt, otherHash, p.slhDsaPk, NEVER));
        (p.mlDsaPk, p.mlDsaSig) = (other.mlDsaPk, other.mlDsaSig);
        vm.prank(dev);
        vm.expectRevert(PQLockVault.BadSlhDsaSignature.selector);
        vault.lock(address(token), AMT, unlockAt, NEVER, p);
    }

    /// @dev A lock without a second key would let whoever extends it choose that key.
    function test_EveryLockRegistersBothKeys() public {
        bytes32 mlHash = keccak256(_sign(1, 0).mlDsaPk);
        bytes32 digest = vault.lockDigest(dev, address(token), AMT, unlockAt, mlHash, 0, NEVER);
        PQLockVault.Proof memory p = _sign(1, digest);
        p.slhDsaPk = 0;
        p.slhDsaSig = bytes.concat(keccak256(abi.encodePacked(bytes32(0), digest)), new bytes(7824));
        vm.prank(dev);
        vm.expectRevert(PQLockVault.SlhDsaRequired.selector);
        vault.lock(address(token), AMT, unlockAt, NEVER, p);

        uint256 id = _lock(unlockAt);
        p = _sign(1, vault.extendDigest(id, unlockAt + 1, NEVER));
        PQLockVault.Proof memory q = _sign(9, vault.extendDigest(id, unlockAt + 1, NEVER));
        (p.slhDsaPk, p.slhDsaSig) = (q.slhDsaPk, q.slhDsaSig);
        vm.prank(stranger);
        vm.expectRevert(PQLockVault.WrongKey.selector);
        vault.extend(id, unlockAt + 1, NEVER, p);
    }

    function test_CopiedProofCannotRegisterTheKeyForAnotherWallet() public {
        token.transfer(stranger, AMT);
        PQLockVault.Proof memory p = _signLock(1, dev, address(token), AMT, unlockAt);
        vm.startPrank(stranger);
        token.approve(address(vault), AMT);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.lock(address(token), AMT, unlockAt, NEVER, p);
        vm.stopPrank();
        vm.prank(dev);
        assertEq(vault.getLock(vault.lock(address(token), AMT, unlockAt, NEVER, p)).creator, dev);
    }

    function test_ExtendVoidsOldReleases() public {
        uint256 id = _lock(unlockAt);
        PQLockVault.Proof memory old = _signUnlock(1, id, dev, AMT);
        uint64 later = unlockAt + 30 days;
        vault.extend(id, later, NEVER, _sign(1, vault.extendDigest(id, later, NEVER)));
        vm.warp(later - 1);
        _refused(PQLockVault.NotUnlockedYet.selector, id, dev, AMT, old);
        vm.warp(later);
        _refused(PQLockVault.BadMlDsaSignature.selector, id, dev, AMT, old);
        _release(1, id, safe, AMT);
        assertEq(token.balanceOf(safe), AMT);
    }

    function test_CannotShortenOrOverflowTheLock() public {
        uint256 id = _lock(unlockAt);
        PQLockVault.Proof memory p = _sign(1, vault.extendDigest(id, unlockAt - 1, NEVER));
        vm.expectRevert(PQLockVault.BadUnlockTime.selector);
        vault.extend(id, unlockAt - 1, NEVER, p);
        uint64 millis = uint64(block.timestamp * 1000);
        p = _sign(1, vault.extendDigest(id, millis, NEVER));
        vm.expectRevert(PQLockVault.BadUnlockTime.selector);
        vault.extend(id, millis, NEVER, p);
        vm.expectRevert(PQLockVault.BadUnlockTime.selector);
        vault.lock(address(token), AMT, millis, NEVER, p);
        vm.expectRevert(PQLockVault.BadUnlockTime.selector);
        vault.lock(address(token), AMT, uint64(block.timestamp), NEVER, p);
    }

    function test_ExtendForOneLockDoesNotMoveAnother() public {
        uint256 a = _lock(unlockAt);
        uint256 b = _lock(unlockAt);
        PQLockVault.Proof memory p = _sign(1, vault.extendDigest(a, unlockAt + 1, NEVER));
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.extend(b, unlockAt + 1, NEVER, p);
    }

    function test_RecipientCannotBeNobodyOrTheVault() public {
        uint256 id = _lock(unlockAt);
        vm.warp(unlockAt);
        address[2] memory bad = [address(0), address(vault)];
        for (uint256 i; i < 2; i++) {
            _refused(PQLockVault.BadRecipient.selector, id, bad[i], AMT, _signUnlock(1, id, bad[i], AMT));
        }
    }

    function test_PermanentLockNeverOpens() public {
        uint64 forever = vault.PERMANENT();
        uint256 id = _lock(forever);
        PQLockVault.Proof memory p = _signUnlock(1, id, dev, AMT);
        vm.warp(forever);
        _refused(PQLockVault.NotUnlockedYet.selector, id, dev, AMT, p);
    }

    // ---- deadlines

    /// @dev The extend reverts for lack of gas, which leaves its proof public. Nobody may use it later.
    function test_FailedExtendCannotBeReplayedAfterItsDeadline() public {
        uint256 id = _lock(unlockAt);
        uint64 forever = vault.PERMANENT();
        uint64 deadline = uint64(block.timestamp + 30 minutes);
        PQLockVault.Proof memory p = _sign(1, vault.extendDigest(id, forever, deadline));
        vm.expectRevert();
        vault.extend{gas: 30_000}(id, forever, deadline, p);
        vm.startPrank(stranger);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector); // the deadline itself is signed
        vault.extend(id, forever, NEVER, p);
        vm.warp(deadline + 1);
        vm.expectRevert(PQLockVault.Expired.selector);
        vault.extend(id, forever, deadline, p);
        vm.warp(deadline);
        vault.extend(id, forever, deadline, p); // the last valid second
    }

    function test_FailedLockCannotBeReplayedAfterItsDeadline() public {
        uint64 deadline = uint64(block.timestamp + 30 minutes);
        PQLockVault.Proof memory p = _signLock(1, dev, address(token), AMT, unlockAt, deadline);
        vm.startPrank(dev);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.lock(address(token), AMT, unlockAt, NEVER, p);
        vm.warp(deadline + 1);
        vm.expectRevert(PQLockVault.Expired.selector);
        vault.lock(address(token), AMT, unlockAt, deadline, p);
        vm.warp(deadline);
        vault.lock(address(token), AMT, unlockAt, deadline, p);
    }

    function test_FailedReleaseCannotBeReplayedAfterItsDeadline() public {
        uint256 id = _lock(unlockAt);
        vm.warp(unlockAt);
        uint64 deadline = uint64(block.timestamp + 30 minutes);
        PQLockVault.Proof memory p = _sign(1, vault.unlockDigest(id, dev, AMT, deadline));
        vm.startPrank(stranger);
        _refused(PQLockVault.BadMlDsaSignature.selector, id, dev, AMT, p);
        vm.warp(deadline + 1);
        vm.expectRevert(PQLockVault.Expired.selector);
        vault.unlock(id, dev, AMT, deadline, p);
        vm.warp(deadline);
        vault.unlock(id, dev, AMT, deadline, p);
    }

    function test_PartialReleaseVoidsAnUnusedExtend() public {
        uint256 id = _lock(unlockAt);
        vm.warp(unlockAt);
        uint64 later = unlockAt + 1 days;
        PQLockVault.Proof memory p = _sign(1, vault.extendDigest(id, later, NEVER));
        _release(1, id, safe, 40e18);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.extend(id, later, NEVER, p);
    }

    // ---- tokens that misbehave

    function test_FeeOnTransferCreditsOnlyWhatArrived() public {
        TaxToken tax = new TaxToken();
        uint256[2] memory ids = [_own(tax, AMT, 1), _own(tax, AMT, 1)];
        vm.warp(unlockAt);
        for (uint256 i; i < 2; i++) {
            assertEq(vault.getLock(ids[i]).amount, 95e18);
            _release(1, ids[i], safe, 95e18);
        }
        assertEq(tax.balanceOf(address(vault)), 0);
        assertEq(vault.owed(address(tax)), 0);
        assertEq(tax.balanceOf(safe), 2 * 90.25e18);
    }

    function test_ReentrantTokenCannotDoubleCount() public {
        ReentrantToken re = new ReentrantToken();
        PQLockVault.Proof memory inner = _signLock(1, address(re), address(re), AMT, unlockAt);
        re.arm(vault, abi.encodeCall(vault.lock, (address(re), AMT, unlockAt, NEVER, inner)));
        uint256 id = _own(re, AMT, 1);
        assertEq(re.innerError(), bytes4(keccak256("ReentrancyGuardReentrantCall()")));
        assertEq(vault.getLock(id).amount, AMT);
        assertEq(re.balanceOf(address(vault)), AMT);
    }

    /// @dev The inner call carries a signature that is valid at that moment, so only the guard can stop it.
    function test_HostileTokenCannotReenterRelease() public {
        ReentrantToken re = new ReentrantToken();
        uint256 id = _own(re, AMT, 1);
        _own(re, AMT, 1);
        vm.warp(unlockAt);
        PQLockVault.Proof memory outer = _signUnlock(1, id, safe, 40e18);
        uint256 snap = vm.snapshotState();
        vault.unlock(id, safe, 40e18, NEVER, outer);
        PQLockVault.Proof memory inner = _signUnlock(1, id, safe, 60e18);
        vm.revertToState(snap);
        re.arm(vault, abi.encodeCall(vault.unlock, (id, safe, 60e18, NEVER, inner)));
        vault.unlock(id, safe, 40e18, NEVER, outer);
        assertEq(re.innerError(), bytes4(keccak256("ReentrancyGuardReentrantCall()")));
        assertEq(vault.getLock(id).amount, 60e18);
        assertEq(re.balanceOf(address(vault)), 160e18);
    }

    function test_HostileTokenCannotExtendDuringARelease() public {
        ReentrantToken re = new ReentrantToken();
        uint256 a = _own(re, AMT, 1);
        uint256 b = _own(re, AMT, 1);
        vm.warp(unlockAt);
        uint64 later = unlockAt + 1 days;
        PQLockVault.Proof memory inner = _sign(1, vault.extendDigest(b, later, NEVER));
        re.arm(vault, abi.encodeCall(vault.extend, (b, later, NEVER, inner)));
        _release(1, a, safe, AMT);
        assertEq(re.innerError(), bytes4(keccak256("ReentrancyGuardReentrantCall()")));
        assertEq(vault.getLock(b).unlockTime, unlockAt);
    }

    function test_SurchargeIsPaidByTheLockBeingReleased() public {
        SurchargeToken sur = new SurchargeToken();
        uint256 a = _own(sur, AMT, 1);
        uint256 b = _own(sur, AMT, 1);
        vm.warp(unlockAt);
        _refused(PQLockVault.BadAmount.selector, a, safe, AMT, _signUnlock(1, a, safe, AMT));
        PQLockVault.Proof memory p = _signUnlock(1, a, safe, 90e18);
        vm.expectEmit(address(vault));
        emit PQLockVault.Unlocked(a, address(sur), safe, 90e18, 1e18);
        vault.unlock(a, safe, 90e18, NEVER, p);
        assertEq(vault.getLock(a).amount, 1e18);
        assertEq(vault.getLock(b).amount, AMT);
        assertEq(vault.owed(address(sur)), 101e18);
        assertEq(sur.balanceOf(address(vault)), 101e18);
    }

    /// @dev What the vault holds beyond its locks belongs to none of them, so it pays for rounding first.
    function test_YieldCoversRoundingOnAFullRelease() public {
        RoundingToken t = new RoundingToken();
        uint256 a = _own(t, AMT, 1);
        uint256 b = _own(t, AMT, 1);
        t.accrue(address(vault), 1);
        vm.warp(unlockAt);
        _release(1, a, safe, AMT);
        assertTrue(vault.getLock(a).released);
        assertEq(t.balanceOf(address(vault)), AMT);
        PQLockVault.Proof memory p = _signUnlock(1, b, safe, AMT);
        vm.expectRevert(); // no yield left: the token has nothing to round with
        vault.unlock(b, safe, AMT, NEVER, p);
        _release(1, b, safe, AMT - 1);
        assertTrue(vault.getLock(b).released);
        assertEq(t.balanceOf(address(vault)), 0);
    }

    function test_InertTransferKeepsTheLockOpen() public {
        InertToken t = new InertToken();
        uint256 id = _own(t, AMT, 1);
        vm.warp(unlockAt);
        t.setInert(true);
        PQLockVault.Proof memory p = _signUnlock(1, id, safe, AMT);
        _refused(PQLockVault.NothingSent.selector, id, safe, AMT, p);
        t.setInert(false);
        vault.unlock(id, safe, AMT, NEVER, p);
        assertEq(t.balanceOf(safe), AMT);
    }

    function test_InertNFTKeepsTheLockOpen() public {
        ReissuedNFT nft = new ReissuedNFT();
        nft.issue(address(this), 7);
        nft.approve(address(vault), 7);
        uint256 id = _lockBy(address(this), address(nft), 7, unlockAt, 1);
        vm.warp(unlockAt);
        nft.setInert(true);
        PQLockVault.Proof memory p = _signUnlock(1, id, safe, 7);
        _refused(PQLockVault.NothingSent.selector, id, safe, 7, p);
        nft.setInert(false);
        vault.unlock(id, safe, 7, NEVER, p);
        assertEq(nft.ownerOf(7), safe);
    }

    function test_NothingArrivingMakesNoLock() public {
        PQLockVault.Proof memory p = _signLock(1, dev, address(token), 0, unlockAt);
        vm.prank(dev);
        vm.expectRevert(PQLockVault.NothingReceived.selector);
        vault.lock(address(token), 0, unlockAt, NEVER, p);

        InertToken t = new InertToken();
        t.setInert(true);
        p = _signLock(1, address(this), address(t), AMT, unlockAt);
        vm.expectRevert(PQLockVault.NothingReceived.selector);
        vault.lock(address(t), AMT, unlockAt, NEVER, p);

        ReissuedNFT nft = new ReissuedNFT();
        nft.issue(address(this), 7);
        nft.setInert(true);
        p = _signLock(1, address(this), address(nft), 7, unlockAt);
        vm.expectRevert(PQLockVault.NothingReceived.selector);
        vault.lock(address(nft), 7, unlockAt, NEVER, p);
        assertEq(vault.lockCount(), 0);
    }

    /// @dev A release from a cut balance, surcharge included, must never lower what is left per locked token.
    function testFuzz_CutBalanceIsSharedFairlyToTheLastUnit(uint256 a, uint256 b, uint256 cut, uint256 part) public {
        SurchargeToken t = new SurchargeToken();
        a = bound(a, 100, 1e9);
        b = bound(b, 100, 1e9);
        uint256 id = _own(t, a, 1);
        _own(t, b, 1);
        uint256 owed = a + b;
        uint256 held = bound(cut, owed / 2, owed - 1);
        deal(address(t), address(vault), held);
        vm.warp(unlockAt);
        part = bound(part, 10, a * 8 / 10);
        _release(1, id, safe, part);
        uint256 owedLeft = vault.owed(address(t));
        assertGe(t.balanceOf(address(vault)) * owed, held * owedLeft);
        assertEq(owedLeft, vault.getLock(id).amount + b);
    }

    /// @dev The vault loses 10%. Whoever releases first must not be paid with the tokens of the others.
    function test_ShrinkIsSharedByAllLocks() public {
        ShrinkingToken t = new ShrinkingToken();
        uint256 victim = _own(t, AMT, 1);
        uint256 other = _own(t, 400e18, 2);
        t.cut(address(vault), 50e18);

        PQLockVault.Proof memory late = _signLock(3, address(this), address(t), AMT, unlockAt);
        vm.expectRevert(PQLockVault.UnsupportedToken.selector); // a newcomer would pay for the old loss
        vault.lock(address(t), AMT, unlockAt, NEVER, late);

        vm.warp(unlockAt);
        _release(2, other, makeAddr("first"), 300e18);
        _release(2, other, makeAddr("first"), 100e18);
        assertEq(t.balanceOf(makeAddr("first")), 360e18);
        _release(1, victim, safe, AMT);
        assertEq(t.balanceOf(safe), 90e18);
        assertTrue(vault.getLock(victim).released);
        assertEq(vault.owed(address(t)), 0);

        vault.lock(address(t), AMT, unlockAt + 1, NEVER, _signLock(3, address(this), address(t), AMT, unlockAt + 1));
    }

    /// @dev Half the balance is gone and the token charges a tenth on top. The second lock still gets its half.
    function test_SurchargeOnAShrunkBalanceLeavesTheOthersTheirShare() public {
        SurchargeToken t = new SurchargeToken();
        uint256 a = _own(t, AMT, 1);
        uint256 b = _own(t, AMT, 1);
        vm.prank(address(vault));
        t.transfer(address(0xdead), 100e18 / uint256(11) * 10); // leaves 100 and a few units
        uint256 held = t.balanceOf(address(vault));
        vm.warp(unlockAt);
        _release(1, a, safe, 50e18);
        uint256 share = t.balanceOf(address(vault)) * AMT / vault.owed(address(t));
        assertGe(share, held / 2);
        assertEq(vault.owed(address(t)), vault.getLock(a).amount + vault.getLock(b).amount);
    }

    function test_EmptiedVaultKeepsTheLockOpen() public {
        ShrinkingToken t = new ShrinkingToken();
        uint256 id = _own(t, AMT, 1);
        t.cut(address(vault), AMT);
        vm.warp(unlockAt);
        _refused(PQLockVault.NothingSent.selector, id, safe, AMT, _signUnlock(1, id, safe, AMT));
    }

    function test_NFTWithoutERC165IsRefused() public {
        OldNFT nft = new OldNFT();
        nft.mint(address(this), 7);
        PQLockVault.Proof memory p = _signLock(1, address(this), address(nft), 7, unlockAt);
        vm.expectRevert(PQLockVault.UnsupportedToken.selector);
        vault.lock(address(nft), 7, unlockAt, NEVER, p);
    }

    /// @dev Asking wrapped OKB for ownerOf runs its deposit fallback, which must not eat the caller's gas.
    function test_WrappedNativeLocksAtNormalGas() public {
        WrappedNative w = new WrappedNative();
        (bool ok,) = address(w).call{value: AMT}("");
        assertTrue(ok);
        w.approve(address(vault), AMT);
        PQLockVault.Proof memory p = _signLock(1, address(this), address(w), AMT, unlockAt);
        uint256 before = gasleft();
        vault.lock(address(w), AMT, unlockAt, NEVER, p);
        assertLt(before - gasleft(), 1_000_000);
    }

    function test_PartialReleaseFreesCappedTokenAndCannotReplay() public {
        CappedToken cap = new CappedToken();
        uint256 id = _own(cap, AMT, 1);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _signUnlock(1, id, safe, AMT);
        vm.expectRevert("max tx");
        vault.unlock(id, safe, AMT, NEVER, p);
        p = _signUnlock(1, id, safe, 40e18);
        vault.unlock(id, safe, 40e18, NEVER, p);
        _refused(PQLockVault.BadMlDsaSignature.selector, id, safe, 40e18, p);
        _refused(PQLockVault.BadAmount.selector, id, safe, 61e18, _signUnlock(1, id, safe, 61e18));
        _release(1, id, safe, 40e18);
        assertFalse(vault.getLock(id).released);
        _release(1, id, safe, 20e18);
        assertTrue(vault.getLock(id).released);
        assertEq(cap.balanceOf(safe), AMT);
    }

    function test_RebaseDuringDepositIsNotCredited() public {
        RebasingToken rb = new RebasingToken();
        _own(rb, AMT, 1);
        rb.arm(address(vault));
        assertEq(vault.getLock(_own(rb, AMT, 1)).amount, AMT);
    }

    function test_OldNFTLockCannotTakeAReissuedId() public {
        ReissuedNFT nft = new ReissuedNFT();
        uint256[2] memory ids;
        address[2] memory who = [stranger, dev];
        for (uint256 i; i < 2; i++) {
            nft.issue(who[i], 7);
            vm.prank(who[i]);
            nft.approve(address(vault), 7);
            ids[i] = _lockBy(who[i], address(nft), 7, unlockAt, uint8(i + 1));
        }
        nft.setInert(true);
        PQLockVault.Proof memory p = _signLock(1, stranger, address(nft), 7, unlockAt);
        vm.prank(stranger);
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.lock(address(nft), 7, unlockAt, NEVER, p);
        nft.setInert(false);

        vm.warp(unlockAt);
        _refused(PQLockVault.NotAllowed.selector, ids[0], stranger, 7, _signUnlock(1, ids[0], stranger, 7));
        _release(2, ids[1], safe, 7);
        assertEq(nft.ownerOf(7), safe);
    }

    // ---- precompile answers

    /// @dev Only a clean call that returns exactly 32 bytes holding 1 may count as a valid signature.
    function test_EveryOtherPrecompileAnswerRefusesRelease() public {
        bytes memory yes = hex"600160005260206000f3";
        bytes[7] memory answers = [
            bytes(hex"00"), // empty return, which is also what a missing precompile gives
            hex"60206000f3", // 0
            hex"600260005260206000f3", // 2
            hex"600160005260406000f3", // 1 followed by another word
            hex"600160005360016000f3", // the single byte 01
            hex"600160005260206000fd", // revert carrying 1
            hex"5b600056" // burns all gas
        ];
        _precompiles(yes);
        uint256 id = _lock(unlockAt);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _signUnlock(1, id, safe, AMT);
        address[2] memory precompiles = [PQVerifier.ML_DSA_65, PQVerifier.SLH_DSA_128S];
        bytes4[2] memory errors = [PQLockVault.BadMlDsaSignature.selector, PQLockVault.BadSlhDsaSignature.selector];
        for (uint256 k; k < 2; k++) {
            for (uint256 i; i < answers.length; i++) {
                vm.etch(precompiles[k], answers[i]);
                vm.expectRevert(errors[k]);
                vault.unlock{gas: 10_000_000}(id, safe, AMT, NEVER, p);
            }
            vm.etch(precompiles[k], yes);
        }
        vault.unlock{gas: 10_000_000}(id, safe, AMT, NEVER, p);
        assertEq(token.balanceOf(safe), AMT);
    }

    /// @dev The precompiles say yes to everything here, so only the length checks can refuse.
    function test_KeyAndSignatureLengthsAreExact() public {
        _precompiles(hex"600160005260206000f3");
        uint16[3][6] memory lengths = [
            [uint16(1951), 3309, 7856],
            [uint16(1953), 3309, 7856],
            [uint16(1952), 3308, 7856],
            [uint16(1952), 3310, 7856],
            [uint16(1952), 3309, 7855],
            [uint16(1952), 3309, 7857]
        ];
        vm.startPrank(dev);
        for (uint256 i; i < 6; i++) {
            PQLockVault.Proof memory p = PQLockVault.Proof(
                new bytes(lengths[i][0]), new bytes(lengths[i][1]), bytes32(uint256(1)), new bytes(lengths[i][2])
            );
            vm.expectRevert(i < 4 ? PQLockVault.BadMlDsaSignature.selector : PQLockVault.BadSlhDsaSignature.selector);
            vault.lock(address(token), AMT, unlockAt, NEVER, p);
        }
    }

    // ---- owner powers and the external surface

    function test_IdentitySBTHookIsSetOnceByOwner() public {
        SBT sbt = new SBT();
        assertFalse(vault.hasIdentitySBT(dev));
        vm.prank(dev);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, dev));
        vault.setIdentitySBT(address(sbt));
        vault.setIdentitySBT(address(sbt));
        sbt.mint(dev);
        assertTrue(vault.hasIdentitySBT(dev));
        assertFalse(vault.hasIdentitySBT(safe));
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.setIdentitySBT(address(token));
    }

    function test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly() public {
        uint256 id = _lock(unlockAt);
        assertEq(vault.getLock(id).lockedAtBlock, block.number);
        address payable treasury = payable(makeAddr("treasury"));
        uint256 max = vault.MAX_LOCK_FEE();
        vm.prank(dev);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, dev));
        vault.setLockFee(1, treasury);
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.setLockFee(max + 1, treasury);
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.setLockFee(1, payable(address(0)));
        vault.setLockFee(max, treasury);

        PQLockVault.Proof memory p = _signLock(1, dev, address(token), AMT, unlockAt);
        deal(dev, 10 ether);
        vm.startPrank(dev);
        vm.expectRevert(PQLockVault.WrongFee.selector);
        vault.lock(address(token), AMT, unlockAt, NEVER, p);
        vm.expectRevert(PQLockVault.WrongFee.selector);
        vault.lock{value: max + 1}(address(token), AMT, unlockAt, NEVER, p);
        vault.lock{value: max}(address(token), AMT, unlockAt, NEVER, p);
        vm.stopPrank();
        assertEq(treasury.balance, max);
        assertEq(address(vault).balance, 0);

        vm.warp(unlockAt);
        _release(1, id, safe, AMT);
        assertEq(token.balanceOf(safe), AMT);
    }

    function test_FeeReceiverCannotBlockRelease() public {
        uint256 id = _lock(unlockAt);
        vault.setLockFee(1, payable(address(new RefusesOKB())));
        vm.warp(unlockAt);
        _release(1, id, safe, AMT);
        assertEq(token.balanceOf(safe), AMT);
    }

    function test_OwnerIsGivenAtDeployAndHandedOverInTwoSteps() public {
        vault = new PQLockVault(dev);
        assertEq(vault.owner(), dev);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        new PQLockVault(address(0));
        vm.prank(dev);
        vault.transferOwnership(safe);
        assertEq(vault.owner(), dev); // a wrong address cannot take the role by accident
        vm.prank(safe);
        vault.acceptOwnership();
        assertEq(vault.owner(), safe);
        vm.prank(dev);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, dev));
        vault.setLockFee(0, payable(dev));
    }

    function test_LimitsAreTheDocumentedOnes() public view {
        assertEq(vault.PERMANENT(), type(uint64).max);
        assertEq(vault.MAX_DURATION(), 36500 days);
        assertEq(vault.MAX_LOCK_FEE(), 0.5 ether);
    }

    /// @dev Pins the external surface and bans code that could replace or destroy the vault.
    function test_NoUpgradePathAndNoNewEntryPoint() public view {
        string memory json = vm.readFile("out/PQLockVault.sol/PQLockVault.json");
        assertEq(vm.parseJsonKeys(json, ".methodIdentifiers").length, 25, "review every new function");
        bytes memory code = address(vault).code;
        uint256 end = code.length - 2 - uint16(bytes2(bytes.concat(code[code.length - 2], code[code.length - 1])));
        for (uint256 i; i < end; i++) {
            uint8 op = uint8(code[i]);
            assertTrue(op != 0xf4 && op != 0xf2 && op != 0xff, "DELEGATECALL, CALLCODE or SELFDESTRUCT");
            if (op >= 0x60 && op <= 0x7f) i += op - 0x5f;
        }
    }

    /// @dev The same values are in scripts/digests.mjs and in the web app's tests.
    function test_DigestsMatchTheOnesSignedOffchain() public {
        vm.chainId(196);
        vm.warp(1_700_000_000);
        vm.etch(address(0x1111111111111111111111111111111111111111), address(vault).code);
        vault = PQLockVault(0x1111111111111111111111111111111111111111);
        vm.store(address(vault), bytes32(0), bytes32(uint256(1)));
        vm.prank(dev);
        token.approve(address(vault), type(uint256).max);
        for (uint256 i; i < 8; i++) {
            _lockBy(dev, address(token), 1000, 1_800_000_000, 1);
        }
        address c = 0x2222222222222222222222222222222222222222;
        assertEq(
            vault.lockDigest(
                c,
                0x3333333333333333333333333333333333333333,
                1000,
                1_800_000_000,
                0x5555555555555555555555555555555555555555555555555555555555555555,
                0x4444444444444444444444444444444444444444444444444444444444444444,
                1_799_999_999
            ),
            0x7268bfae34efeaad16b86bee92c1278279013f16e786ea9b5b366feeb5dec07e
        );
        assertEq(
            vault.extendDigest(7, 1_900_000_000, 1_799_999_999),
            0x51d8d45ee01abb510ffeefd5d8f8aac89e798fd5f800780530fefbb37d666246
        );
        assertEq(
            vault.unlockDigest(7, c, 400, 1_799_999_999),
            0x1896af2599832d8dcf456583533ae03d8ebe7c67ff137e136682e416e67fcbef
        );
    }

    // ---- reading

    function test_PagesThroughLocks() public {
        for (uint256 i; i < 3; i++) {
            _lock(unlockAt);
        }
        assertEq(vault.lockCountOf(address(token)), 3);
        uint256[] memory page = vault.locksOf(address(token), 1, 10);
        assertEq(page.length, 2);
        assertEq(page[1], 2);
        assertEq(vault.locksOf(address(token), 3, 10).length, 0);
        assertEq(vault.locksOf(address(token), 0, 2).length, 2);
    }

    function test_EventsRebuildTheLockList() public {
        PQLockVault.Proof memory k = _sign(1, 0);
        bytes32 hash = keccak256(k.mlDsaPk);
        vm.expectEmit(address(vault));
        emit PQLockVault.Locked(0, address(token), dev, AMT, unlockAt, false, hash, k.slhDsaPk);
        uint256 id = _lock(unlockAt);
        ReissuedNFT nft = new ReissuedNFT();
        nft.issue(address(this), 7);
        nft.approve(address(vault), 7);
        vm.expectEmit(address(vault));
        emit PQLockVault.Locked(1, address(nft), address(this), 7, unlockAt, true, hash, k.slhDsaPk);
        uint256 nftId = _lockBy(address(this), address(nft), 7, unlockAt, 1);

        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _signUnlock(1, id, safe, 40e18);
        vm.expectEmit(address(vault));
        emit PQLockVault.Unlocked(id, address(token), safe, 40e18, 60e18);
        vault.unlock(id, safe, 40e18, NEVER, p);
        p = _signUnlock(1, nftId, safe, 7);
        vm.expectEmit(address(vault));
        emit PQLockVault.Unlocked(nftId, address(nft), safe, 7, 0);
        vault.unlock(nftId, safe, 7, NEVER, p);
    }

    // ---- real Uniswap positions on an X Layer mainnet fork

    function _forkPosition(address manager, uint256 tokenId) internal {
        address holder = IPositions(manager).ownerOf(tokenId);
        unlockAt = uint64(block.timestamp + 1 days);
        vm.prank(holder);
        IPositions(manager).approve(address(vault), tokenId);
        uint256 id = _lockBy(holder, manager, tokenId, unlockAt, 1);
        assertEq(IPositions(manager).ownerOf(tokenId), address(vault));
        assertTrue(vault.getLock(id).isNFT);
        vm.warp(unlockAt);
        _refused(PQLockVault.BadAmount.selector, id, safe, tokenId + 1, _signUnlock(1, id, safe, tokenId + 1));
        PQLockVault.Proof memory p = _signUnlock(1, id, safe, tokenId);
        vault.unlock(id, safe, tokenId, NEVER, p);
        assertEq(IPositions(manager).ownerOf(tokenId), safe);
        _refused(PQLockVault.AlreadyReleased.selector, id, safe, tokenId, p);
    }

    function _fork() internal {
        vm.createSelectFork("xlayer");
        _precompiles(type(LocalPrecompile).runtimeCode);
        vault = new PQLockVault(address(this));
    }

    function test_Fork_RealV3PositionLocksAndReleases() public {
        _fork();
        address manager = 0x315e413A11AB0df498eF83873012430ca36638Ae;
        _forkPosition(manager, IPositions(manager).tokenByIndex(0));
    }

    /// @dev The newest V4 position that still exists and has no subscriber yet.
    function _v4Position() internal view returns (address manager, uint256 id) {
        manager = 0xcF1EAFC6928dC385A342E7C6491d371d2871458b;
        for (id = IV4Subscribe(manager).nextTokenId() - 1;; id--) {
            try IPositions(manager).ownerOf(id) returns (address) {
                if (IV4Subscribe(manager).subscriber(id) == address(0)) return (manager, id);
            } catch {}
        }
    }

    function test_Fork_RealV4PositionLocksAndReleases() public {
        _fork();
        (address manager, uint256 id) = _v4Position();
        _forkPosition(manager, id);
    }

    function test_Fork_V4PositionWithSubscriberLocksAndReleases() public {
        _fork();
        (address manager, uint256 id) = _v4Position();
        Subscriber watcher = new Subscriber();
        vm.prank(IPositions(manager).ownerOf(id));
        IV4Subscribe(manager).subscribe(id, address(watcher), "");
        _forkPosition(manager, id);
        assertTrue(watcher.left(), "the move into the vault ends the subscription");
    }
}
