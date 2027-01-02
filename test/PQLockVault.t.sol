// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {PQLockVault} from "../src/PQLockVault.sol";
import {PQVerifier} from "../src/PQVerifier.sol";

interface VmRpc {
    function rpc(string calldata urlOrAlias, string calldata method, string calldata params)
        external
        returns (bytes memory);
    function toString(bytes calldata value) external pure returns (string memory);
    function toString(address value) external pure returns (string memory);
}

/// @dev Foundry's EVM has no X Layer precompiles. This forwards each call to the live mainnet one.
contract LivePrecompile {
    fallback(bytes calldata input) external returns (bytes memory) {
        VmRpc vm = VmRpc(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);
        return vm.rpc(
            "xlayer",
            "eth_call",
            string.concat('[{"to":"', vm.toString(address(this)), '","data":"', vm.toString(input), '"},"latest"]')
        );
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

contract PQLockVaultTest is Test {
    PQLockVault vault;
    Token token;
    address dev = makeAddr("dev");
    address safe = makeAddr("safe");
    uint64 unlockAt;
    uint256 constant AMT = 100e18;

    function setUp() public {
        bytes memory code = type(LivePrecompile).runtimeCode;
        vm.etch(PQVerifier.ML_DSA_65, code);
        vm.etch(PQVerifier.SLH_DSA_128S, code);
        vm.allowCheatcodes(PQVerifier.ML_DSA_65);
        vm.allowCheatcodes(PQVerifier.SLH_DSA_128S);
        vm.warp(1_800_000_000);
        unlockAt = uint64(block.timestamp + 30 days);
        vault = new PQLockVault();
        token = new Token();
        token.transfer(dev, 1_000e18);
        vm.prank(dev);
        token.approve(address(vault), type(uint256).max);
    }

    function _sign(uint8 seed, bytes32 digest, bool slh) internal returns (PQLockVault.Proof memory p) {
        string[] memory c = new string[](5);
        (c[0], c[1]) = ("node", "scripts/sign.mjs");
        (c[2], c[3], c[4]) = (vm.toString(seed), vm.toString(digest), slh ? "1" : "0");
        (p.mlDsaPk, p.mlDsaSig, p.slhDsaPk, p.slhDsaSig) = abi.decode(vm.ffi(c), (bytes, bytes, bytes32, bytes));
    }

    function _slhPk(uint8 seed) internal returns (bytes32) {
        return _sign(seed, bytes32(0), true).slhDsaPk;
    }

    function _lock(uint64 until, bool slh) internal returns (uint256) {
        bytes32 pk = slh ? _slhPk(1) : bytes32(0);
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(dev, address(token), AMT, until, pk), slh);
        vm.prank(dev);
        return vault.lock(address(token), AMT, until, p);
    }

    function test_LockThenUnlockWithPQSignature() public {
        uint256 id = _lock(unlockAt, false);
        assertEq(token.balanceOf(address(vault)), AMT);
        assertEq(vault.getLock(id).creator, dev);
        assertEq(vault.locksOf(address(token), 0, 10).length, 1);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _sign(1, vault.unlockDigest(id, safe, AMT), false);
        vm.prank(makeAddr("relayer"));
        vault.unlock(id, safe, AMT, p);
        assertEq(token.balanceOf(safe), AMT);
        assertTrue(vault.getLock(id).released);
        vm.expectRevert(PQLockVault.AlreadyReleased.selector);
        vault.unlock(id, safe, AMT, p);
    }

    function test_RejectsUnlockBeforeTime() public {
        uint256 id = _lock(unlockAt, false);
        vm.warp(unlockAt - 1);
        PQLockVault.Proof memory p = _sign(1, vault.unlockDigest(id, dev, AMT), false);
        vm.expectRevert(PQLockVault.NotUnlockedYet.selector);
        vault.unlock(id, dev, AMT, p);
    }

    function test_RejectsBadSignatures() public {
        uint256 id = _lock(unlockAt, false);
        vm.warp(unlockAt);
        PQLockVault.Proof memory good = _sign(1, vault.unlockDigest(id, dev, AMT), false);
        PQLockVault.Proof memory p = abi.decode(abi.encode(good), (PQLockVault.Proof));
        p.mlDsaSig[100] ^= 0x01;
        vm.startPrank(dev); // the creator's ECDSA key gets no special treatment
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, dev, AMT, p);
        p.mlDsaSig = "";
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, dev, AMT, p);
        p.mlDsaSig = bytes.concat(good.mlDsaSig, hex"00");
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, dev, AMT, p);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector); // redirecting the payout
        vault.unlock(id, safe, AMT, good);
        p = _sign(2, vault.unlockDigest(id, dev, AMT), false);
        vm.expectRevert(PQLockVault.WrongKey.selector);
        vault.unlock(id, dev, AMT, p);
    }

    function test_SignatureForOneLockDoesNotOpenAnother() public {
        uint256 a = _lock(unlockAt, false);
        uint256 b = _lock(unlockAt, false);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _sign(1, vault.unlockDigest(a, dev, AMT), false);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(b, dev, AMT, p);
    }

    function test_LockNeedsProofOfKey() public {
        PQLockVault.Proof memory p = _sign(1, keccak256("other"), false);
        vm.prank(dev);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.lock(address(token), AMT, unlockAt, p);
    }

    function test_FeeOnTransferCreditsOnlyWhatArrived() public {
        TaxToken tax = new TaxToken();
        tax.approve(address(vault), type(uint256).max);
        uint256[2] memory ids;
        for (uint256 i; i < 2; i++) {
            PQLockVault.Proof memory p =
                _sign(1, vault.lockDigest(address(this), address(tax), AMT, unlockAt, 0), false);
            ids[i] = vault.lock(address(tax), AMT, unlockAt, p);
            assertEq(vault.getLock(ids[i]).amount, 95e18);
        }
        vm.warp(unlockAt);
        for (uint256 i; i < 2; i++) {
            vault.unlock(ids[i], safe, 95e18, _sign(1, vault.unlockDigest(ids[i], safe, 95e18), false));
        }
        assertEq(tax.balanceOf(address(vault)), 0);
        assertEq(tax.balanceOf(safe), 2 * 90.25e18);
    }

    function test_ReentrantTokenCannotDoubleCount() public {
        ReentrantToken re = new ReentrantToken();
        re.approve(address(vault), type(uint256).max);
        PQLockVault.Proof memory inner = _sign(1, vault.lockDigest(address(re), address(re), AMT, unlockAt, 0), false);
        re.arm(vault, abi.encodeCall(vault.lock, (address(re), AMT, unlockAt, inner)));
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(address(this), address(re), AMT, unlockAt, 0), false);
        uint256 id = vault.lock(address(re), AMT, unlockAt, p);
        assertEq(re.innerError(), bytes4(keccak256("ReentrancyGuardReentrantCall()")));
        assertEq(vault.getLock(id).amount, AMT);
        assertEq(re.balanceOf(address(vault)), AMT);
    }

    function test_ExtendNeedsBothSchemesAndVoidsOldSignatures() public {
        uint256 id = _lock(unlockAt, false);
        PQLockVault.Proof memory oldUnlock = _sign(1, vault.unlockDigest(id, dev, AMT), false);
        uint64 later = unlockAt + 30 days;
        bytes32 pk = _slhPk(1);

        PQLockVault.Proof memory p = _sign(1, vault.extendDigest(id, later, 0), false);
        vm.expectRevert(PQLockVault.SlhDsaRequired.selector);
        vault.extend(id, later, p);
        p = _sign(1, vault.extendDigest(id, later, pk), true);
        bytes1 b = p.slhDsaSig[100];
        p.slhDsaSig[100] = b ^ 0x01;
        vm.expectRevert(PQLockVault.BadSlhDsaSignature.selector);
        vault.extend(id, later, p);
        p.slhDsaSig[100] = b;
        vault.extend(id, later, p);
        assertEq(vault.getLock(id).unlockTime, later);

        vm.warp(later - 1);
        vm.expectRevert(PQLockVault.NotUnlockedYet.selector);
        vault.unlock(id, dev, AMT, oldUnlock);
        vm.warp(later);
        vm.expectRevert(PQLockVault.WrongKey.selector); // ML-DSA alone is no longer enough
        vault.unlock(id, dev, AMT, oldUnlock);
        oldUnlock.slhDsaPk = pk;
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, dev, AMT, oldUnlock);
        vault.unlock(id, safe, AMT, _sign(1, vault.unlockDigest(id, safe, AMT), true));
        assertEq(token.balanceOf(safe), AMT);
    }

    function test_CannotShortenOrOverflowTheLock() public {
        uint256 id = _lock(unlockAt, true);
        bytes32 pk = _slhPk(1);
        PQLockVault.Proof memory p = _sign(1, vault.extendDigest(id, unlockAt - 1, pk), true);
        vm.expectRevert(PQLockVault.BadUnlockTime.selector);
        vault.extend(id, unlockAt - 1, p);
        uint64 millis = uint64(block.timestamp * 1000);
        vm.expectRevert(PQLockVault.BadUnlockTime.selector);
        vault.lock(address(token), AMT, millis, p);
        vm.expectRevert(PQLockVault.BadUnlockTime.selector);
        vault.lock(address(token), AMT, uint64(block.timestamp), p);
    }

    function test_PermanentLockNeedsSlhAndNeverOpens() public {
        uint64 forever = vault.PERMANENT();
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(dev, address(token), AMT, forever, 0), false);
        vm.prank(dev);
        vm.expectRevert(PQLockVault.SlhDsaRequired.selector);
        vault.lock(address(token), AMT, forever, p);
        uint256 id = _lock(forever, true);
        p = _sign(1, vault.unlockDigest(id, dev, AMT), true);
        vm.warp(forever);
        vm.expectRevert(PQLockVault.NotUnlockedYet.selector);
        vault.unlock(id, dev, AMT, p);
    }

    function test_FailsClosedWithoutPrecompile() public {
        vm.etch(PQVerifier.ML_DSA_65, "");
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(dev, address(token), AMT, unlockAt, 0), false);
        vm.prank(dev);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.lock(address(token), AMT, unlockAt, p);
    }

    function test_IdentitySBTHookIsSetOnceByDeployer() public {
        SBT sbt = new SBT();
        assertFalse(vault.hasIdentitySBT(dev));
        vm.prank(dev);
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.setIdentitySBT(address(sbt));
        vault.setIdentitySBT(address(sbt));
        sbt.mint(dev);
        assertTrue(vault.hasIdentitySBT(dev));
        assertFalse(vault.hasIdentitySBT(safe));
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.setIdentitySBT(address(token));
    }

    function test_PartialReleaseFreesCappedTokenAndCannotReplay() public {
        CappedToken cap = new CappedToken();
        cap.approve(address(vault), type(uint256).max);
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(address(this), address(cap), AMT, unlockAt, 0), false);
        uint256 id = vault.lock(address(cap), AMT, unlockAt, p);
        vm.warp(unlockAt);
        p = _sign(1, vault.unlockDigest(id, safe, AMT), false);
        vm.expectRevert("max tx");
        vault.unlock(id, safe, AMT, p);
        p = _sign(1, vault.unlockDigest(id, safe, 40e18), false);
        vault.unlock(id, safe, 40e18, p);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, safe, 40e18, p);
        p = _sign(1, vault.unlockDigest(id, safe, 61e18), false);
        vm.expectRevert(PQLockVault.BadAmount.selector);
        vault.unlock(id, safe, 61e18, p);
        vault.unlock(id, safe, 40e18, _sign(1, vault.unlockDigest(id, safe, 40e18), false));
        assertFalse(vault.getLock(id).released);
        vault.unlock(id, safe, 20e18, _sign(1, vault.unlockDigest(id, safe, 20e18), false));
        assertTrue(vault.getLock(id).released);
        assertEq(cap.balanceOf(safe), AMT);
    }

    function test_RebaseDuringDepositIsNotCredited() public {
        RebasingToken rb = new RebasingToken();
        rb.approve(address(vault), type(uint256).max);
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(address(this), address(rb), AMT, unlockAt, 0), false);
        vault.lock(address(rb), AMT, unlockAt, p);
        rb.arm(address(vault));
        assertEq(vault.getLock(vault.lock(address(rb), AMT, unlockAt, p)).amount, AMT);
    }

    function test_OldNFTLockCannotTakeAReissuedId() public {
        ReissuedNFT nft = new ReissuedNFT();
        address thief = makeAddr("thief");
        uint256[2] memory ids;
        address[2] memory who = [thief, dev];
        for (uint256 i; i < 2; i++) {
            nft.issue(who[i], 7);
            PQLockVault.Proof memory q =
                _sign(uint8(i + 1), vault.lockDigest(who[i], address(nft), 7, unlockAt, 0), false);
            vm.startPrank(who[i]);
            nft.approve(address(vault), 7);
            ids[i] = vault.lock(address(nft), 7, unlockAt, q);
            vm.stopPrank();
        }
        nft.setInert(true);
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(thief, address(nft), 7, unlockAt, 0), false);
        vm.prank(thief);
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.lock(address(nft), 7, unlockAt, p);
        nft.setInert(false);

        vm.warp(unlockAt);
        p = _sign(1, vault.unlockDigest(ids[0], thief, 7), false);
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.unlock(ids[0], thief, 7, p);
        vault.unlock(ids[1], safe, 7, _sign(2, vault.unlockDigest(ids[1], safe, 7), false));
        assertEq(nft.ownerOf(7), safe);
    }

    function test_FeeIsZeroByDefaultCappedAndPaidByNewLocksOnly() public {
        uint256 id = _lock(unlockAt, false);
        assertEq(vault.getLock(id).lockedAtBlock, block.number);
        address payable treasury = payable(makeAddr("treasury"));
        uint256 max = vault.MAX_LOCK_FEE();
        vm.prank(dev);
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.setLockFee(1, treasury);
        vm.expectRevert(PQLockVault.NotAllowed.selector);
        vault.setLockFee(max + 1, treasury);
        vault.setLockFee(max, treasury);

        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(dev, address(token), AMT, unlockAt, 0), false);
        deal(dev, 10 ether);
        vm.startPrank(dev);
        vm.expectRevert(PQLockVault.WrongFee.selector);
        vault.lock(address(token), AMT, unlockAt, p);
        vm.expectRevert(PQLockVault.WrongFee.selector);
        vault.lock{value: max + 1}(address(token), AMT, unlockAt, p);
        vault.lock{value: max}(address(token), AMT, unlockAt, p);
        vm.stopPrank();
        assertEq(treasury.balance, max);
        assertEq(address(vault).balance, 0);

        vm.warp(unlockAt);
        vault.unlock(id, safe, AMT, _sign(1, vault.unlockDigest(id, safe, AMT), false));
        assertEq(token.balanceOf(safe), AMT);
    }

    /// @dev Same key, same lock id, same terms: only the vault address or the chain differs.
    function test_SignatureIsBoundToVaultAndChain() public {
        uint256 id = _lock(unlockAt, false);
        PQLockVault first = vault;
        vault = new PQLockVault();
        vm.prank(dev);
        token.approve(address(vault), type(uint256).max);
        assertEq(_lock(unlockAt, false), id);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _sign(1, first.unlockDigest(id, safe, AMT), false);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, safe, AMT, p);
        uint256 home = block.chainid;
        vm.chainId(1952);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        first.unlock(id, safe, AMT, p);
        vm.chainId(home);
        first.unlock(id, safe, AMT, p);
        assertEq(token.balanceOf(safe), AMT);
    }

    function test_CopiedProofCannotRegisterTheKeyForAnotherWallet() public {
        address thief = makeAddr("thief");
        token.transfer(thief, AMT);
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(dev, address(token), AMT, unlockAt, 0), false);
        vm.startPrank(thief);
        token.approve(address(vault), AMT);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.lock(address(token), AMT, unlockAt, p);
        vm.stopPrank();
        vm.prank(dev);
        assertEq(vault.getLock(vault.lock(address(token), AMT, unlockAt, p)).creator, dev);
    }

    function test_TwoKeyLockNeverOpensWithOneSignature() public {
        uint256 id = _lock(unlockAt, true);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _sign(1, vault.unlockDigest(id, safe, AMT), false);
        vm.expectRevert(PQLockVault.WrongKey.selector);
        vault.unlock(id, safe, AMT, p);
        p.slhDsaPk = _slhPk(1);
        vm.expectRevert(PQLockVault.BadSlhDsaSignature.selector);
        vault.unlock(id, safe, AMT, p);
        vault.unlock(id, safe, AMT, _sign(1, vault.unlockDigest(id, safe, AMT), true));
        assertEq(token.balanceOf(safe), AMT);
    }

    /// @dev The inner call carries a signature that is valid at that moment, so only the guard can stop it.
    function test_HostileTokenCannotReenterRelease() public {
        ReentrantToken re = new ReentrantToken();
        re.approve(address(vault), type(uint256).max);
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(address(this), address(re), AMT, unlockAt, 0), false);
        uint256 id = vault.lock(address(re), AMT, unlockAt, p);
        vault.lock(address(re), AMT, unlockAt, p);
        vm.warp(unlockAt);
        PQLockVault.Proof memory outer = _sign(1, vault.unlockDigest(id, safe, 40e18), false);
        uint256 snap = vm.snapshotState();
        vault.unlock(id, safe, 40e18, outer);
        bytes32 innerDigest = vault.unlockDigest(id, safe, 60e18);
        vm.revertToState(snap);
        re.arm(vault, abi.encodeCall(vault.unlock, (id, safe, 60e18, _sign(1, innerDigest, false))));
        vault.unlock(id, safe, 40e18, outer);
        assertEq(re.innerError(), bytes4(keccak256("ReentrancyGuardReentrantCall()")));
        assertEq(vault.getLock(id).amount, 60e18);
        assertEq(re.balanceOf(address(vault)), 160e18);
    }

    function test_SurchargeIsPaidByTheLockBeingReleased() public {
        SurchargeToken sur = new SurchargeToken();
        sur.approve(address(vault), type(uint256).max);
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(address(this), address(sur), AMT, unlockAt, 0), false);
        uint256 a = vault.lock(address(sur), AMT, unlockAt, p);
        uint256 b = vault.lock(address(sur), AMT, unlockAt, p);
        vm.warp(unlockAt);
        p = _sign(1, vault.unlockDigest(a, safe, AMT), false);
        vm.expectRevert(PQLockVault.BadAmount.selector);
        vault.unlock(a, safe, AMT, p);
        vault.unlock(a, safe, 90e18, _sign(1, vault.unlockDigest(a, safe, 90e18), false));
        assertEq(vault.getLock(a).amount, 1e18);
        assertEq(vault.getLock(b).amount, AMT);
        assertEq(sur.balanceOf(address(vault)), 101e18);
    }

    function test_FeeReceiverCannotBlockRelease() public {
        uint256 id = _lock(unlockAt, false);
        vault.setLockFee(1, payable(address(new RefusesOKB())));
        vm.warp(unlockAt);
        vault.unlock(id, safe, AMT, _sign(1, vault.unlockDigest(id, safe, AMT), false));
        assertEq(token.balanceOf(safe), AMT);
    }

    /// @dev Only a clean call that returns exactly 32 bytes holding 1 may count as a valid signature.
    function test_EveryOtherPrecompileAnswerRefusesRelease() public {
        bytes memory yes = hex"600160005260206000f3";
        bytes[7] memory answers = [
            bytes(hex"00"), // empty return
            hex"60206000f3", // 0
            hex"600260005260206000f3", // 2
            hex"600160005260406000f3", // 1 followed by another word
            hex"600160005360016000f3", // the single byte 01
            hex"600160005260206000fd", // revert carrying 1
            hex"5b600056" // burns all gas
        ];
        PQLockVault.Proof memory p =
            PQLockVault.Proof(new bytes(1952), new bytes(3309), bytes32(uint256(1)), new bytes(7856));
        vm.etch(PQVerifier.ML_DSA_65, yes);
        vm.etch(PQVerifier.SLH_DSA_128S, yes);
        vm.prank(dev);
        uint256 id = vault.lock(address(token), AMT, unlockAt, p);
        vm.warp(unlockAt);
        address[2] memory precompiles = [PQVerifier.ML_DSA_65, PQVerifier.SLH_DSA_128S];
        bytes4[2] memory errors = [PQLockVault.BadMlDsaSignature.selector, PQLockVault.BadSlhDsaSignature.selector];
        for (uint256 k; k < 2; k++) {
            for (uint256 i; i < answers.length; i++) {
                vm.etch(precompiles[k], answers[i]);
                vm.expectRevert(errors[k]);
                vault.unlock{gas: 10_000_000}(id, safe, AMT, p);
            }
            vm.etch(precompiles[k], yes);
        }
        vault.unlock{gas: 10_000_000}(id, safe, AMT, p);
        assertEq(token.balanceOf(safe), AMT);
    }

    /// @dev Pins the external surface and bans code that could replace or destroy the vault.
    function test_NoUpgradePathAndNoNewEntryPoint() public view {
        string memory json = vm.readFile("out/PQLockVault.sol/PQLockVault.json");
        assertEq(vm.parseJsonKeys(json, ".methodIdentifiers").length, 20, "review every new function");
        bytes memory code = address(vault).code;
        uint256 end = code.length - 2 - uint16(bytes2(bytes.concat(code[code.length - 2], code[code.length - 1])));
        for (uint256 i; i < end; i++) {
            uint8 op = uint8(code[i]);
            assertTrue(op != 0xf4 && op != 0xf2 && op != 0xff, "DELEGATECALL, CALLCODE or SELFDESTRUCT");
            if (op >= 0x60 && op <= 0x7f) i += op - 0x5f;
        }
    }

    function test_PagesThroughLocks() public {
        for (uint256 i; i < 3; i++) {
            _lock(unlockAt, false);
        }
        assertEq(vault.lockCountOf(address(token)), 3);
        uint256[] memory page = vault.locksOf(address(token), 1, 10);
        assertEq(page.length, 2);
        assertEq(page[1], 2);
        assertEq(vault.locksOf(address(token), 3, 10).length, 0);
        assertEq(vault.locksOf(address(token), 0, 2).length, 2);
    }

    /// @dev Real Uniswap V3 position manager on an X Layer mainnet fork.
    function test_Fork_RealV3PositionLocksAndReleases() public {
        vm.createSelectFork("xlayer");
        bytes memory code = type(LivePrecompile).runtimeCode;
        vm.etch(PQVerifier.ML_DSA_65, code);
        vm.allowCheatcodes(PQVerifier.ML_DSA_65);
        vault = new PQLockVault();
        unlockAt = uint64(block.timestamp + 1 days);
        IPositions nft = IPositions(0x315e413A11AB0df498eF83873012430ca36638Ae);
        uint256 tokenId = nft.tokenByIndex(0);
        address owner = nft.ownerOf(tokenId);
        PQLockVault.Proof memory p = _sign(1, vault.lockDigest(owner, address(nft), tokenId, unlockAt, 0), false);
        vm.startPrank(owner);
        nft.approve(address(vault), tokenId);
        uint256 id = vault.lock(address(nft), tokenId, unlockAt, p);
        vm.stopPrank();
        assertEq(nft.ownerOf(tokenId), address(vault));
        assertTrue(vault.getLock(id).isNFT);
        vm.warp(unlockAt);
        vm.expectRevert(PQLockVault.BadAmount.selector);
        vault.unlock(id, safe, tokenId + 1, p);
        p = _sign(1, vault.unlockDigest(id, safe, tokenId), false);
        vault.unlock(id, safe, tokenId, p);
        assertEq(nft.ownerOf(tokenId), safe);
        vm.expectRevert(PQLockVault.AlreadyReleased.selector);
        vault.unlock(id, safe, tokenId, p);
    }
}
