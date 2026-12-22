// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {ILeanSphincs} from "../interfaces/ILeanSphincs.sol";
import {ISignatureValidator} from "../interfaces/ISignatureValidator.sol";

/**
 * @title leanSPHINCS Signer
 * @notice An EIP-1271 signer for a leanSPHINCS public key, to use as a post-quantum owner of a Safe (a contract
 *         signature, `v = 0`).
 * @dev leanSPHINCS signs 40-byte messages: the signer accepts signatures of the 32-byte hash followed by
 *      {MESSAGE_SUFFIX}. It holds no funds and has no other functionality.
 */
contract LeanSphincsSigner is ISignatureValidator {
    /**
     * @dev The legacy EIP-1271 magic value, used by Safe v1.3.0 and v1.4.1 for contract signatures.
     *      Precomputed value of: `bytes4(keccak256("isValidSignature(bytes,bytes)"))`.
     */
    bytes4 internal constant LEGACY_EIP1271_MAGIC_VALUE = 0x20c13b0b;

    /**
     * @notice The last 8 bytes of the 40-byte leanSPHINCS message, after the 32-byte hash: all zero.
     */
    bytes8 public constant MESSAGE_SUFFIX = 0;

    /**
     * @dev The length of a leanSPHINCS signature. The verifier reverts for signatures of any other length, so the
     *      signer rejects them without calling it.
     */
    uint256 internal constant SIGNATURE_LENGTH = 6772;

    /**
     * @notice The leanSPHINCS verifier.
     */
    ILeanSphincs public immutable VERIFIER;

    /**
     * @notice The first half of the public key, `PK.seed`.
     */
    bytes20 public immutable PUBKEY_SEED;

    /**
     * @notice The second half of the public key, `PK.root`.
     */
    bytes20 public immutable PUBKEY_ROOT;

    /**
     * @param verifier The leanSPHINCS verifier.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     */
    constructor(ILeanSphincs verifier, bytes20 pubkeySeed, bytes20 pubkeyRoot) {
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
     *      WARNING: Unlike for ECDSA owners, the v1.3.0 `CompatibilityFallbackHandler` does not include the Safe's
     *      domain separator in the `_data` that contract owners sign for EIP-1271 message signatures. A message
     *      signature from this signer can therefore be reused for any other Safe that uses this fallback handler, on
     *      any chain, where this signer meets the threshold. To ensure that message signatures are bound to the Safe,
     *      use Safe v1.4.1 or newer, or the v1.4.1 `CompatibilityFallbackHandler` on Safe v1.3.0, when using this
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
        if (signature.length != SIGNATURE_LENGTH) return false;
        return VERIFIER.verify(abi.encodePacked(PUBKEY_SEED, PUBKEY_ROOT), abi.encodePacked(hash, MESSAGE_SUFFIX), signature);
    }
}
