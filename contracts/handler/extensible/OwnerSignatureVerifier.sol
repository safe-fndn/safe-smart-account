// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.4 <0.9.0;

import {SafeMessageHash} from "../../common/SafeMessageHash.sol";
import {ISafe, ERC1271, ISafeSignatureVerifier} from "./SignatureVerifierMuxer.sol";

/**
 * @title Owner Signature Verifier
 * @notice An {ISafeSignatureVerifier} that verifies off-chain signatures from the owners of a Safe.
 * @dev The {ExtensibleFallbackHandler} only accepts messages approved on-chain with {SignMessageLib} by default. A Safe
 *      can enable off-chain owner signatures for a specific EIP-712 domain by setting this contract as the verifier for
 *      that domain with `setDomainVerifier(domainSeparator, ownerSignatureVerifier)`. Signatures must then be wrapped in
 *      the `safeSignature(bytes32 domainSeparator, bytes32 typeHash, bytes encodeData, bytes payload)` envelope, with the
 *      owner signatures as the `payload`. The owners sign the `SafeMessage` hash of the EIP-712 hash, the same hash as
 *      for the other fallback handlers, so signatures can't be replayed across Safes that share owners.
 *      Requires Safe >= 1.5.0, as it uses the `checkSignatures(address,bytes32,bytes)` overload that was introduced in
 *      that version. The {ExtensibleFallbackHandler} itself supports Safe >= 1.3.0.
 * @author @safe-global/safe-protocol
 */
contract OwnerSignatureVerifier is ISafeSignatureVerifier, SafeMessageHash {
    /**
     * @inheritdoc ISafeSignatureVerifier
     */
    function isValidSafeSignature(
        ISafe safe,
        address,
        bytes32 _hash,
        bytes32,
        bytes32,
        bytes calldata,
        bytes calldata payload
    ) external view override returns (bytes4 magic) {
        safe.checkSignatures(address(0), getSafeMessageHash(safe, abi.encode(_hash)), payload);
        magic = ERC1271.isValidSignature.selector;
    }
}
