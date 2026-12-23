// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

/**
 * @title leanSPHINCS Verifier Interface
 * @notice The interface of the leanSPHINCS verifier, deployed from the bytecode vendored in `vendor/lean-sphincs`.
 */
interface ILeanSphincs {
    /**
     * @notice Verifies a leanSPHINCS signature.
     * @dev Signatures that are not valid are rejected by returning `false`. The verifier reverts for calldata that is
     *      not the canonical ABI encoding of the call, including arguments of the wrong length.
     * @param pk The 40-byte public key, `PK.seed` (20 bytes) followed by `PK.root` (20 bytes).
     * @param message The 40-byte message.
     * @param sig The 6772-byte signature.
     * @return Whether `sig` is a valid signature of the message under the public key.
     */
    function verify(bytes calldata pk, bytes calldata message, bytes calldata sig) external pure returns (bool);
}
