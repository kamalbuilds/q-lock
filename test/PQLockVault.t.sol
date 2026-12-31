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

/// @dev Calls back into the vault during transferFrom to try to count one deposit twice.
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

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        if (payload.length > 0) {
            bytes memory p = payload;
            delete payload;
            (bool ok, bytes memory ret) = address(vault).call(p);
            if (!ok) innerError = bytes4(ret);
        }
        return super.transferFrom(from, to, value);
    }
}

contract SBT is ERC721("PQ ID", "PQID") {
    function mint(address to) external {
        _mint(to, 1);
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
        assertEq(vault.locksOf(address(token)).length, 1);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _sign(1, vault.unlockDigest(id, safe), false);
        vm.prank(makeAddr("relayer"));
        vault.unlock(id, safe, p);
        assertEq(token.balanceOf(safe), AMT);
        assertTrue(vault.getLock(id).released);
        vm.expectRevert(PQLockVault.AlreadyReleased.selector);
        vault.unlock(id, safe, p);
    }

    function test_RejectsUnlockBeforeTime() public {
        uint256 id = _lock(unlockAt, false);
        vm.warp(unlockAt - 1);
        PQLockVault.Proof memory p = _sign(1, vault.unlockDigest(id, dev), false);
        vm.expectRevert(PQLockVault.NotUnlockedYet.selector);
        vault.unlock(id, dev, p);
    }

    function test_RejectsBadSignatures() public {
        uint256 id = _lock(unlockAt, false);
        vm.warp(unlockAt);
        PQLockVault.Proof memory good = _sign(1, vault.unlockDigest(id, dev), false);
        PQLockVault.Proof memory p = abi.decode(abi.encode(good), (PQLockVault.Proof));
        p.mlDsaSig[100] ^= 0x01;
        vm.startPrank(dev); // the creator's ECDSA key gets no special treatment
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, dev, p);
        p.mlDsaSig = "";
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, dev, p);
        p.mlDsaSig = bytes.concat(good.mlDsaSig, hex"00");
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, dev, p);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector); // redirecting the payout
        vault.unlock(id, safe, good);
        p = _sign(2, vault.unlockDigest(id, dev), false);
        vm.expectRevert(PQLockVault.WrongKey.selector);
        vault.unlock(id, dev, p);
    }

    function test_SignatureForOneLockDoesNotOpenAnother() public {
        uint256 a = _lock(unlockAt, false);
        uint256 b = _lock(unlockAt, false);
        vm.warp(unlockAt);
        PQLockVault.Proof memory p = _sign(1, vault.unlockDigest(a, dev), false);
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(b, dev, p);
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
            vault.unlock(ids[i], safe, _sign(1, vault.unlockDigest(ids[i], safe), false));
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
        PQLockVault.Proof memory oldUnlock = _sign(1, vault.unlockDigest(id, dev), false);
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
        vault.unlock(id, dev, oldUnlock);
        vm.warp(later);
        vm.expectRevert(PQLockVault.WrongKey.selector); // ML-DSA alone is no longer enough
        vault.unlock(id, dev, oldUnlock);
        oldUnlock.slhDsaPk = pk;
        vm.expectRevert(PQLockVault.BadMlDsaSignature.selector);
        vault.unlock(id, dev, oldUnlock);
        vault.unlock(id, safe, _sign(1, vault.unlockDigest(id, safe), true));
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
        p = _sign(1, vault.unlockDigest(id, dev), true);
        vm.warp(forever);
        vm.expectRevert(PQLockVault.NotUnlockedYet.selector);
        vault.unlock(id, dev, p);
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
}
