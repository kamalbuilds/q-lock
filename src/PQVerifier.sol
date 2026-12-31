// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice X Layer's native post-quantum signature precompiles. Every check fails closed.
library PQVerifier {
    address internal constant ML_DSA_65 = 0x786C617965720000000000000000000000000100;
    address internal constant SLH_DSA_128S = 0x786C617965720000000000000000000000000101;

    function mlDsa65(bytes calldata pk, bytes calldata sig, bytes32 digest) internal view returns (bool) {
        // Exact lengths matter: the precompile reads everything after the signature as the message.
        if (pk.length != 1952 || sig.length != 3309) return false;
        return _call(ML_DSA_65, abi.encodePacked(pk, sig, digest));
    }

    function slhDsa128s(bytes32 pk, bytes calldata sig, bytes32 digest) internal view returns (bool) {
        if (sig.length != 7856) return false;
        return _call(SLH_DSA_128S, abi.encodePacked(pk, digest, sig));
    }

    function _call(address precompile, bytes memory input) private view returns (bool) {
        (bool ok, bytes memory out) = precompile.staticcall(input);
        return ok && out.length == 32 && uint256(bytes32(out)) == 1;
    }
}
