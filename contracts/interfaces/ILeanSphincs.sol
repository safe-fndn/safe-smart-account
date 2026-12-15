// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

/**
 * @title leanSPHINCS Verifier Interface
 * @notice The interface of the leanSPHINCS verifier vendored in `vendor/lean-sphincs`.
 */
interface ILeanSphincs {
    /**
     * @notice Verifies a leanSPHINCS signature.
     * @dev Signatures that are not valid are rejected by returning `false`, not by reverting.
     * @param pubkeySeed The first half of the 36-byte public key (`PK.seed`), 18 bytes at the start of the word;
     *        the 14 bytes after it must be zero.
     * @param pubkeyRoot The second half of the 36-byte public key (`PK.root`), 18 bytes at the start of the word;
     *        the 14 bytes after it must be zero.
     * @param m0 The bytes 0 to 31 of the 36-byte message.
     * @param m1 The bytes 32 to 35 of the 36-byte message, at the start of the word; the 28 bytes after them must
     *        be zero.
     * @param sig The 5646-byte signature.
     * @return Whether `sig` is a valid signature of the message under the public key.
     */
    function verify(bytes32 pubkeySeed, bytes32 pubkeyRoot, bytes32 m0, bytes32 m1, bytes calldata sig) external pure returns (bool);
}
