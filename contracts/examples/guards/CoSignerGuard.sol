// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {BaseTransactionGuard} from "./../../base/GuardManager.sol";
import {SecuredSignatureValidator} from "./../../common/SecuredSignatureValidator.sol";
import {Enum} from "./../../interfaces/Enum.sol";
import {ISafe} from "./../../interfaces/ISafe.sol";

/**
 * @title CoSignerGuard - Requires every Safe transaction to also be signed by a co-signer.
 * @notice A transaction guard that requires every Safe transaction to also be signed by a co-signer.
 *         Each Safe configures a single co-signer, which can be any contract implementing EIP-1271: for example, a
 *         Safe with post-quantum owners, or a security or AI agent service. The co-signer signs the Safe transaction
 *         hash, and the signature is checked with strict EIP-1271 semantics.
 * @dev The co-signature is appended to the owner signatures passed to `execTransaction` as a signature extension,
 *      followed by its length and a type hash tagging it as a co-signature:
 *      `{owner signatures}{co-signature}{uint256 co-signature length}{bytes32 TYPE_HASH}`. The Safe ignores the
 *      trailing bytes after the owner signatures, and the guard reads the co-signature from the end. The terminal type
 *      hash ensures that the end of the owner signatures is never mistaken for a co-signature, and versions the
 *      format. An empty co-signature is passed through
 *      to the co-signer, which allows co-signers to pre-approve transaction hashes (for example, a Safe with a
 *      message signed with `SignMessageLib`).
 *
 *      Changing the co-signer, or removing the guard, are themselves Safe transactions and therefore need to be
 *      co-signed. The guard has no escape hatch: if the co-signer stops signing, the Safe cannot execute transactions.
 *      A Safe without a co-signer (the zero address) is not protected: its transactions are allowed without a
 *      co-signature. This allows enabling the guard and setting the co-signer in separate transactions, and setting
 *      the co-signer to the zero address (which needs a co-signature) is equivalent to removing the guard.
 *
 *      This guard only covers Safe transactions and not module transactions, which carry no signatures. A Safe that
 *      relies on the co-signer should not have any modules enabled.
 */
contract CoSignerGuard is BaseTransactionGuard, SecuredSignatureValidator {
    /**
     * @notice The type hash tagging a co-signature signature extension, the last word of the signatures.
     */
    bytes32 public constant TYPE_HASH = keccak256("CoSignerGuard.Signature.v1");

    /**
     * @dev The signature extension overhead: the `uint256` co-signature length and the `bytes32` type hash.
     */
    uint256 private constant EXTENSION_OVERHEAD = 64;

    /**
     * @notice The co-signer of each Safe.
     */
    mapping(address => address) public coSigners;

    /**
     * @notice Emitted when a Safe changes its co-signer.
     * @param safe The Safe.
     * @param coSigner The new co-signer.
     */
    event ChangedCoSigner(address indexed safe, address coSigner);

    /**
     * @notice Sets the co-signer for the calling Safe.
     * @dev When the guard is already enabled for the calling Safe, the transaction setting the co-signer needs to be
     *      co-signed by the current co-signer.
     * @param coSigner The new co-signer, or the zero address to not require a co-signature.
     */
    function setCoSigner(address coSigner) external {
        coSigners[msg.sender] = coSigner;
        emit ChangedCoSigner(msg.sender, coSigner);
    }

    /**
     * @notice Called by the Safe before a transaction is executed.
     * @dev Reverts if the calling Safe has a co-signer and the co-signature is not valid for the Safe transaction
     *      hash. The Safe increments its nonce before calling the guard, so the transaction was signed for the
     *      previous nonce.
     */
    function checkTransaction(
        address to,
        uint256 value,
        bytes memory data,
        Enum.Operation operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address payable refundReceiver,
        bytes calldata signatures,
        address
    ) external view override {
        address coSigner = coSigners[msg.sender];
        if (coSigner == address(0)) {
            return;
        }

        bytes32 safeTxHash = ISafe(payable(msg.sender)).getTransactionHash(
            to,
            value,
            data,
            operation,
            safeTxGas,
            baseGas,
            gasPrice,
            gasToken,
            refundReceiver,
            ISafe(payable(msg.sender)).nonce() - 1
        );
        require(validateContractSignature(coSigner, safeTxHash, coSignature(signatures)), "invalid co-signature");
    }

    /**
     * @notice Called by the Safe after a transaction is executed.
     * @dev No-op.
     */
    function checkAfterExecution(bytes32, bool) external view override {}

    /**
     * @notice Extracts the co-signature from the signature extension at the end of the signatures.
     * @param signatures The signatures, in the
     *                   `{owner signatures}{co-signature}{uint256 co-signature length}{bytes32 TYPE_HASH}` format.
     * @return result The co-signature.
     */
    function coSignature(bytes calldata signatures) internal pure returns (bytes calldata result) {
        uint256 length = signatures.length;
        require(length >= EXTENSION_OVERHEAD && abi.decode(signatures[length - 32:], (bytes32)) == TYPE_HASH, "missing co-signature");
        uint256 end = length - EXTENSION_OVERHEAD;
        uint256 coSignatureLength = abi.decode(signatures[end:end + 32], (uint256));
        require(coSignatureLength <= end, "invalid co-signature length");
        result = signatures[end - coSignatureLength:end];
    }
}
