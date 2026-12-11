// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {ISafe} from "../interfaces/ISafe.sol";

/**
 * @title Safe Message Hash
 * @notice Computes the EIP-712 `SafeMessage(bytes message)` hash that Safe owners sign for messages, and that
 *         {SignMessageLib} approves on-chain.
 */
abstract contract SafeMessageHash {
    /**
     * @dev The precomputed EIP-712 type hash for the Safe message type.
     *      Precomputed value of: `keccak256("SafeMessage(bytes message)")`.
     */
    bytes32 private constant SAFE_MSG_TYPEHASH = 0x60b3cbf8b4a223d68d641b3b6ddf9a298e7f33710cf3d3a9d1146b5a6150fbca;

    /**
     * @notice Returns the pre-image of the `SafeMessage` hash (see {getSafeMessageHash}).
     * @param safe The Safe the message is for.
     * @param message The message to encode.
     * @return The encoded message.
     */
    function encodeSafeMessageData(ISafe safe, bytes memory message) internal view returns (bytes memory) {
        bytes32 safeMessageHash = keccak256(abi.encode(SAFE_MSG_TYPEHASH, keccak256(message)));
        return abi.encodePacked(bytes1(0x19), bytes1(0x01), safe.domainSeparator(), safeMessageHash);
    }

    /**
     * @notice Returns the `SafeMessage` hash of a message.
     * @param safe The Safe the message is for.
     * @param message The message to hash.
     * @return The message hash.
     */
    function getSafeMessageHash(ISafe safe, bytes memory message) internal view returns (bytes32) {
        return keccak256(encodeSafeMessageData(safe, message));
    }
}
