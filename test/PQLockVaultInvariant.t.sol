// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {PQLockVault} from "../src/PQLockVault.sol";
import {PQVerifier} from "../src/PQVerifier.sol";
import {SurchargeToken, TaxToken, Token} from "./PQLockVault.t.sol";

/// @dev Locks, extends, waits and releases in random order. Signatures always pass here: this is about the books.
contract Handler is Test {
    PQLockVault public immutable vault;
    ERC20[3] public tokens;

    constructor(PQLockVault v) {
        vault = v;
        tokens = [ERC20(new Token()), ERC20(new TaxToken()), ERC20(new SurchargeToken())];
        for (uint256 i; i < 3; i++) {
            tokens[i].approve(address(v), type(uint256).max);
        }
    }

    function _proof() private pure returns (PQLockVault.Proof memory) {
        return PQLockVault.Proof(new bytes(1952), new bytes(3309), bytes32(uint256(1)), new bytes(7856));
    }

    function lock(uint256 which, uint256 amount, uint256 duration) external {
        ERC20 token = tokens[which % 3];
        amount = bound(amount, 1, token.balanceOf(address(this)) / 10);
        vault.lock(
            address(token), amount, uint64(block.timestamp + bound(duration, 1, 5 days)), type(uint64).max, _proof()
        );
    }

    function extend(uint256 id, uint256 by) external {
        uint256 count = vault.lockCount();
        if (count == 0) return;
        PQLockVault.Lock memory l = vault.getLock(id % count);
        uint64 from = l.unlockTime > block.timestamp ? l.unlockTime : uint64(block.timestamp);
        if (!l.released) vault.extend(id % count, from + uint64(bound(by, 1, 2 days)), type(uint64).max, _proof());
    }

    function unlock(uint256 id, uint256 amount, bool all) external {
        uint256 count = vault.lockCount();
        if (count == 0) return;
        id %= count;
        PQLockVault.Lock memory l = vault.getLock(id);
        if (l.released) return;
        if (block.timestamp < l.unlockTime) vm.warp(l.unlockTime);
        // leave room for the surcharge, or try to take everything
        amount = all ? l.amount : bound(amount, 1, l.amount < 11 ? 1 : l.amount * 10 / 11);
        try vault.unlock(id, address(this), amount, type(uint64).max, _proof()) {}
        catch {
            // only taking everything from a token that wants a tenth on top may fail
            require(all && l.token == address(tokens[2]), "release refused");
        }
    }

    /// @dev Every lock of the other two tokens must pay out in full, whatever happened before.
    function drain() external {
        for (uint256 id; id < vault.lockCount(); id++) {
            PQLockVault.Lock memory l = vault.getLock(id);
            if (l.released || l.token == address(tokens[2])) continue;
            if (block.timestamp < l.unlockTime) vm.warp(l.unlockTime);
            vault.unlock(id, address(this), l.amount, type(uint64).max, _proof());
        }
    }
}

contract PQLockVaultInvariantTest is Test {
    PQLockVault vault;
    Handler handler;

    function setUp() public {
        vm.etch(PQVerifier.ML_DSA_65, hex"600160005260206000f3");
        vm.etch(PQVerifier.SLH_DSA_128S, hex"600160005260206000f3");
        vm.warp(1_800_000_000);
        vault = new PQLockVault(address(this));
        handler = new Handler(vault);
        targetContract(address(handler));
        bytes4[] memory calls = new bytes4[](3);
        (calls[0], calls[1], calls[2]) = (handler.lock.selector, handler.extend.selector, handler.unlock.selector);
        targetSelector(FuzzSelector(address(handler), calls));
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 60
    /// forge-config: default.invariant.fail-on-revert = true
    function invariant_OpenLocksNeverExceedTheVaultsBalance() public view {
        for (uint256 i; i < 3; i++) {
            address token = address(handler.tokens(i));
            uint256 open;
            uint256[] memory ids = vault.locksOf(token, 0, type(uint256).max);
            for (uint256 k; k < ids.length; k++) {
                PQLockVault.Lock memory l = vault.getLock(ids[k]);
                assertEq(l.released, l.amount == 0);
                open += l.amount;
            }
            assertEq(vault.owed(token), open, "owed");
            assertLe(open, ERC20(token).balanceOf(address(vault)), "balance");
        }
    }

    function afterInvariant() public {
        assertGt(vault.lockCount(), 0, "nothing was locked");
        handler.drain();
        for (uint256 i; i < 2; i++) {
            assertEq(vault.owed(address(handler.tokens(i))), 0);
            assertEq(handler.tokens(i).balanceOf(address(vault)), 0);
        }
    }
}
