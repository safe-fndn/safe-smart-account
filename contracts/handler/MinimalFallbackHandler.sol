// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {ERC1155TokenReceiver} from "../interfaces/ERC1155TokenReceiver.sol";
import {ERC721TokenReceiver} from "../interfaces/ERC721TokenReceiver.sol";
import {ERC777TokensRecipient} from "../interfaces/ERC777TokensRecipient.sol";
import {IERC165} from "../interfaces/IERC165.sol";
import {ISafe} from "../interfaces/ISafe.sol";
import {ISignatureValidator} from "../interfaces/ISignatureValidator.sol";
import {HandlerContext} from "./HandlerContext.sol";

/**
 * @title Minimal Fallback Handler
 * @notice Handles supported tokens' callbacks, allowing Safes to receive these tokens, and implements EIP-1271 for
 *         messages that were approved on-chain by the Safe with {SignMessageLib}.
 * @dev Off-chain owner signatures are intentionally not supported for EIP-1271: messages need to be approved with a
 *      Safe transaction, so that they are subject to the same checks as any other Safe transaction (for example
 *      transaction guards).
 *      ⚠️ WARNING: This contract implements various token callback functions, which makes it
 *      possible for itself to receive these tokens despite not being designed to do so,
 *      PERMANENTLY LOCKING THOSE TOKENS. Do not send tokens to this contract.
 * @author Richard Meissner - @rmeissner
 */
contract MinimalFallbackHandler is
    HandlerContext,
    ERC1155TokenReceiver,
    ERC777TokensRecipient,
    ERC721TokenReceiver,
    IERC165,
    ISignatureValidator
{
    /**
     * @dev The precomputed EIP-712 type hash for the Safe message type.
     *      Precomputed value of: `keccak256("SafeMessage(bytes message)")`.
     */
    bytes32 private constant SAFE_MSG_TYPEHASH = 0x60b3cbf8b4a223d68d641b3b6ddf9a298e7f33710cf3d3a9d1146b5a6150fbca;

    /**
     * @inheritdoc ERC1155TokenReceiver
     */
    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external view override onlyFallback returns (bytes4) {
        return 0xf23a6e61;
    }

    /**
     * @inheritdoc ERC1155TokenReceiver
     */
    function onERC1155BatchReceived(
        address,
        address,
        uint256[] calldata,
        uint256[] calldata,
        bytes calldata
    ) external view override onlyFallback returns (bytes4) {
        return 0xbc197c81;
    }

    /**
     * @inheritdoc ERC721TokenReceiver
     */
    function onERC721Received(address, address, uint256, bytes calldata) external view override onlyFallback returns (bytes4) {
        return 0x150b7a02;
    }

    /**
     * @inheritdoc ERC777TokensRecipient
     * @dev Account that wishes to receive the tokens also needs to register the implementer (this contract) via the ERC-1820 interface registry.
     *      From the standard: "This is done by calling the setInterfaceImplementer function on the ERC-1820 registry with the recipient address as
     *      the address, the keccak256 hash of ERC777TokensRecipient (0xb281fc8c12954d22544db45de3159a39272895b169a852b314f9cc762e44c53b) as the
     *      interface hash, and the address of the contract implementing the ERC777TokensRecipient as the implementer."
     */
    function tokensReceived(address, address, address, uint256, bytes calldata, bytes calldata) external pure override {
        // We implement this for completeness, doesn't really have any value
    }

    /**
     * @notice Returns the hash of a message to be signed by owners.
     * @dev This function assumes that the caller is a Safe contract.
     * @param message Raw message bytes.
     * @return Message hash.
     */
    function getMessageHash(bytes memory message) public view returns (bytes32) {
        return getMessageHashForSafe(ISafe(payable(msg.sender)), message);
    }

    /**
     * @dev Returns the pre-image of the message hash (see {getMessageHashForSafe}).
     * @param safe Safe to which the message is targeted.
     * @param message Message that should be encoded.
     * @return Encoded message.
     */
    function encodeMessageDataForSafe(ISafe safe, bytes memory message) public view returns (bytes memory) {
        bytes32 safeMessageHash = keccak256(abi.encode(SAFE_MSG_TYPEHASH, keccak256(message)));
        return abi.encodePacked(bytes1(0x19), bytes1(0x01), safe.domainSeparator(), safeMessageHash);
    }

    /**
     * @dev Returns the hash of a message that can be signed by owners.
     * @param safe Safe to which the message is targeted.
     * @param message Message that should be hashed.
     * @return Message hash.
     */
    function getMessageHashForSafe(ISafe safe, bytes memory message) public view returns (bytes32) {
        return keccak256(encodeMessageDataForSafe(safe, message));
    }

    /**
     * @notice Implementation of the EIP-1271 signature validation method.
     * @dev This implementation verifies signatures for a `ISafe(msg.sender)`. Only messages approved by the Safe with
     *      {SignMessageLib} are valid, which requires an empty signature. Any non-empty signature is rejected.
     * @param _dataHash Hash of the data signed.
     * @param _signature Signature data, which must be empty.
     * @return The EIP-1271 magic value if the message was approved, reverts otherwise.
     */
    function isValidSignature(bytes32 _dataHash, bytes calldata _signature) external view virtual override returns (bytes4) {
        require(_signature.length == 0, "Signature not supported");
        // Caller should be a Safe.
        ISafe safe = ISafe(payable(msg.sender));
        bytes32 messageHash = getMessageHashForSafe(safe, abi.encode(_dataHash));
        require(safe.signedMessages(messageHash) != 0, "Hash not approved");
        return EIP1271_MAGIC_VALUE;
    }

    /**
     * @inheritdoc IERC165
     * @dev Additionally reports support for the {ISafe} interface, so that a Safe using this fallback handler can be
     *      detected with ERC-165. This is best effort only: the fallback handler cannot know whether the account it
     *      handles calls for actually implements {ISafe}, and makes no such guarantee. In particular, it does not
     *      prove that an account is a Safe, as any contract can use this fallback handler or claim to support the
     *      interface.
     */
    function supportsInterface(bytes4 interfaceId) external view virtual override returns (bool) {
        return
            interfaceId == type(ERC1155TokenReceiver).interfaceId ||
            interfaceId == type(ERC721TokenReceiver).interfaceId ||
            interfaceId == type(IERC165).interfaceId ||
            interfaceId == ISignatureValidator.isValidSignature.selector || // EIP-1271
            interfaceId == type(ISafe).interfaceId;
    }
}
