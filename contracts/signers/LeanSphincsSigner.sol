// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {ILeanSphincs} from "../interfaces/ILeanSphincs.sol";
import {ISignatureValidator} from "../interfaces/ISignatureValidator.sol";

/**
 * @title leanSPHINCS Signer
 * @notice An EIP-1271 signer singleton for a leanSPHINCS public key, to use as a post-quantum owner of a Safe (a
 *         contract signature, `v = 0`).
 * @dev Deployed once as a singleton implementation and invoked via `DELEGATECALL` from 85-byte minimal proxies
 *      created by {LeanSphincsSignerFactory}: a 45-byte EIP-1167 proxy followed by the 40-byte public key
 *      (`PK.seed || PK.root`). Storing the public key in the proxy's trailing runtime bytecode avoids both deploying
 *      the full verifier wrapper per owner and writing storage slots.
 *
 *      leanSPHINCS signs 40-byte messages: the signer accepts signatures of the 32-byte hash followed by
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
     * @dev Byte offset of the 40-byte public key (`PK.seed || PK.root`) in the 85-byte minimal proxy's runtime code
     *      (immediately after the 45-byte EIP-1167 proxy).
     */
    uint256 internal constant PUBKEY_OFFSET = 45;

    /**
     * @dev Byte length of the leanSPHINCS public key (`PK.seed` 20 bytes + `PK.root` 20 bytes).
     */
    uint256 internal constant PUBKEY_LENGTH = 40;

    /**
     * @dev Expected runtime code size of a signer minimal proxy (45-byte EIP-1167 proxy + 40-byte public key).
     *      Checking this rejects direct calls to the singleton and malformed proxies.
     */
    uint256 internal constant PROXY_CODE_SIZE = PUBKEY_OFFSET + PUBKEY_LENGTH;

    /**
     * @notice The leanSPHINCS verifier.
     */
    ILeanSphincs public immutable VERIFIER;

    /**
     * @param verifier The leanSPHINCS verifier.
     */
    constructor(ILeanSphincs verifier) {
        VERIFIER = verifier;
    }

    /**
     * @notice Returns the first half of the public key, `PK.seed`.
     */
    /* solhint-disable-next-line func-name-mixedcase */
    function PUBKEY_SEED() external view returns (bytes20) {
        return _publicKeyPart(PUBKEY_OFFSET);
    }

    /**
     * @notice Returns the second half of the public key, `PK.root`.
     */
    /* solhint-disable-next-line func-name-mixedcase */
    function PUBKEY_ROOT() external view returns (bytes20) {
        return _publicKeyPart(PUBKEY_OFFSET + 20);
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
        bytes memory pubkey = _publicKey();
        if (signature.length != SIGNATURE_LENGTH) return false;
        return VERIFIER.verify(pubkey, abi.encodePacked(hash, MESSAGE_SUFFIX), signature);
    }

    /**
     * @dev Reads the 40-byte public key (`PK.seed || PK.root`) from the proxy's trailing runtime bytecode.
     */
    function _publicKey() internal view returns (bytes memory pubkey) {
        uint256 codeSize;
        /* solhint-disable no-inline-assembly */
        /// @solidity memory-safe-assembly
        assembly {
            codeSize := extcodesize(address())
        }
        require(codeSize == PROXY_CODE_SIZE, "Invalid signer proxy");
        pubkey = new bytes(PUBKEY_LENGTH);
        /// @solidity memory-safe-assembly
        assembly {
            // Zero the second word so bytes 40..63 are guaranteed clean padding before ABI encoding.
            mstore(add(pubkey, 0x40), 0)
            extcodecopy(address(), add(pubkey, 0x20), PUBKEY_OFFSET, PUBKEY_LENGTH)
        }
        /* solhint-enable no-inline-assembly */
    }

    /**
     * @dev Reads a 20-byte half of the public key from the proxy's trailing runtime bytecode at `offset`.
     */
    function _publicKeyPart(uint256 offset) internal view returns (bytes20 part) {
        uint256 codeSize;
        /* solhint-disable no-inline-assembly */
        /// @solidity memory-safe-assembly
        assembly {
            codeSize := extcodesize(address())
        }
        require(codeSize == PROXY_CODE_SIZE, "Invalid signer proxy");
        /// @solidity memory-safe-assembly
        assembly {
            mstore(0x00, 0)
            extcodecopy(address(), 0x00, offset, 20)
            part := mload(0x00)
        }
        /* solhint-enable no-inline-assembly */
    }
}
