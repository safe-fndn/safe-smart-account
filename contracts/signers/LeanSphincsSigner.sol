// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {ILeanSphincs} from "../interfaces/ILeanSphincs.sol";
import {ISignatureValidator} from "../interfaces/ISignatureValidator.sol";

/**
 * @title leanSPHINCS Signer
 * @notice An EIP-1271 signer for a leanSPHINCS public key, to use as a post-quantum owner of a Safe (a contract
 *         signature, `v = 0`).
 * @dev leanSPHINCS signs 36-byte messages: the signer accepts signatures of the 32-byte hash followed by
 *      {MESSAGE_SUFFIX}. It holds no funds and has no other functionality.
 */
contract LeanSphincsSigner is ISignatureValidator {
    /**
     * @dev The legacy EIP-1271 magic value, used by Safe v1.3.0 and v1.4.1 for contract signatures.
     *      Precomputed value of: `bytes4(keccak256("isValidSignature(bytes,bytes)"))`.
     */
    bytes4 internal constant LEGACY_EIP1271_MAGIC_VALUE = 0x20c13b0b;

    /**
     * @notice The last 4 bytes of the 36-byte leanSPHINCS message, after the 32-byte hash.
     * @dev TODO: this should match the scheme used by EIP-8141 `PROOF` frames for their 32-byte messages, once
     *      EIP-8141 uses the parameters of the vendored verifier.
     */
    bytes4 public constant MESSAGE_SUFFIX = "TODO";

    /**
     * @notice The leanSPHINCS verifier.
     */
    ILeanSphincs public immutable VERIFIER;

    /**
     * @notice The first half of the public key, `PK.seed`.
     */
    bytes18 public immutable PUBKEY_SEED;

    /**
     * @notice The second half of the public key, `PK.root`.
     */
    bytes18 public immutable PUBKEY_ROOT;

    /**
     * @param verifier The leanSPHINCS verifier.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     */
    constructor(ILeanSphincs verifier, bytes18 pubkeySeed, bytes18 pubkeyRoot) {
        VERIFIER = verifier;
        PUBKEY_SEED = pubkeySeed;
        PUBKEY_ROOT = pubkeyRoot;
    }

    /**
     * @inheritdoc ISignatureValidator
     * @dev `_signature` is the leanSPHINCS signature of `_hash` followed by {MESSAGE_SUFFIX}.
     */
    function isValidSignature(bytes32 _hash, bytes calldata _signature) external view override returns (bytes4) {
        return _verify(_hash, _signature) ? EIP1271_MAGIC_VALUE : bytes4(0);
    }

    /**
     * @notice Legacy EIP-1271 method to validate a signature, used by Safe v1.3.0 and v1.4.1.
     * @dev `_signature` is the leanSPHINCS signature of `keccak256(_data)` followed by {MESSAGE_SUFFIX}.
     *      WARNING: Safe v1.3.0 with the v1.3.0 `CompatibilityFallbackHandler` passes the raw message as `_data` when
     *      verifying message signatures, and not the `SafeMessage` hash, so `_data` does not include the Safe address
     *      or the chain ID. A message signature from this signer for one such Safe can therefore be reused for any other
     *      such Safe, on any chain, where this signer meets the threshold. A Safe v1.3.0 should switch to the v1.4.1
     *      `CompatibilityFallbackHandler`, or only approve messages on-chain with `SignMessageLib`, when using this
     *      signer as an owner. Transaction signatures are not affected, as their `_data` includes the Safe's domain
     *      separator.
     * @param _data The signed data.
     * @param _signature The signature of the data.
     * @return The legacy EIP-1271 magic value `0x20c13b0b` if the signature is valid.
     */
    function isValidSignature(bytes calldata _data, bytes calldata _signature) external view returns (bytes4) {
        return _verify(keccak256(_data), _signature) ? LEGACY_EIP1271_MAGIC_VALUE : bytes4(0);
    }

    /**
     * @dev Returns whether `signature` is a valid leanSPHINCS signature of `hash` followed by {MESSAGE_SUFFIX}.
     */
    function _verify(bytes32 hash, bytes calldata signature) internal view returns (bool) {
        return VERIFIER.verify(bytes32(PUBKEY_SEED), bytes32(PUBKEY_ROOT), hash, bytes32(MESSAGE_SUFFIX), signature);
    }
}
