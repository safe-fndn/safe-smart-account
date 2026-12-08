// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {ERC1155TokenReceiver} from "../interfaces/ERC1155TokenReceiver.sol";
import {ERC721TokenReceiver} from "../interfaces/ERC721TokenReceiver.sol";
import {ERC777TokensRecipient} from "../interfaces/ERC777TokensRecipient.sol";
import {IERC165} from "../interfaces/IERC165.sol";
import {ISafe} from "../interfaces/ISafe.sol";
import {HandlerContext} from "./HandlerContext.sol";

/**
 * @title Token Callback Handler
 * @notice Handles supported tokens' callbacks, allowing Safes to receive these tokens.
 * @dev ⚠️ WARNING: This contract implements various token callback functions, which makes it
 *      possible for itself to receive these tokens despite not being designed to do so,
 *      PERMANENTLY LOCKING THOSE TOKENS. Do not send tokens to this contract.
 * @author Richard Meissner - @rmeissner
 */
contract TokenCallbackHandler is HandlerContext, ERC1155TokenReceiver, ERC777TokensRecipient, ERC721TokenReceiver, IERC165 {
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
            interfaceId == type(ISafe).interfaceId;
    }
}
