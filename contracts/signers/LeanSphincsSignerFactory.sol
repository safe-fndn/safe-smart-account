// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {CodeChecker} from "../common/CodeChecker.sol";
import {ILeanSphincs} from "../interfaces/ILeanSphincs.sol";
import {LeanSphincsSigner} from "./LeanSphincsSigner.sol";

/**
 * @title leanSPHINCS Signer Factory
 * @notice Deploys minimal proxy {LeanSphincsSigner}s with `CREATE2`, so that each leanSPHINCS public key has exactly
 *         one signer address, which can be computed before it is deployed.
 * @dev Each created signer is an 85-byte runtime contract: a 45-byte EIP-1167 minimal proxy delegating to {SINGLETON},
 *      followed by the 40-byte public key (`pubkeySeed || pubkeyRoot`). Only use signers created by this factory as
 *      Safe owners: a public key behind two different signer contracts would count as two owners towards the threshold.
 *      The singleton (and its verifier) is fixed, so a future verifier (for example, a precompile) means a new
 *      singleton and factory, and owners move to its signers with `swapOwner`.
 */
contract LeanSphincsSignerFactory is CodeChecker {
    /**
     * @notice A signer was created.
     * @param signer The address of the signer.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     */
    event SignerCreated(address indexed signer, bytes20 pubkeySeed, bytes20 pubkeyRoot);

    /**
     * @dev The 9-byte creation stub (`PUSH1 0x55 DUP1 PUSH1 0x09 RETURNDATASIZE CODECOPY RETURNDATASIZE RETURN`)
     *      concatenated with the 10-byte EIP-1167 runtime prefix before the 20-byte singleton address.
     */
    bytes19 internal constant PROXY_CREATION_PREFIX = 0x60558060093d393df3363d3d373d3d3d363d73;

    /**
     * @dev The 15-byte EIP-1167 runtime suffix after the 20-byte singleton address, before the 40-byte public key.
     */
    bytes15 internal constant PROXY_RUNTIME_SUFFIX = 0x5af43d82803e903d91602b57fd5bf3;

    /**
     * @notice The {LeanSphincsSigner} singleton implementation that created signers delegate to.
     */
    LeanSphincsSigner public immutable SINGLETON;

    /**
     * @notice The leanSPHINCS verifier of the signers.
     */
    ILeanSphincs public immutable VERIFIER;

    /**
     * @param singleton The {LeanSphincsSigner} singleton implementation.
     */
    constructor(LeanSphincsSigner singleton) {
        require(hasCode(address(singleton)), "Singleton contract not deployed");
        SINGLETON = singleton;
        VERIFIER = singleton.VERIFIER();
    }

    /**
     * @notice Returns the 94-byte `CREATE2` creation code of the minimal proxy signer for a public key.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     * @return The creation code of the signer proxy.
     */
    function signerCreationCode(bytes20 pubkeySeed, bytes20 pubkeyRoot) public view returns (bytes memory) {
        return abi.encodePacked(PROXY_CREATION_PREFIX, address(SINGLETON), PROXY_RUNTIME_SUFFIX, pubkeySeed, pubkeyRoot);
    }

    /**
     * @notice Returns the address of the signer of a public key, whether or not it is already created.
     * @dev The salt is zero: the singleton and the public key are embedded in the creation code, so its hash already
     *      determines the address.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     * @return signer The address of the signer.
     */
    function getSigner(bytes20 pubkeySeed, bytes20 pubkeyRoot) public view returns (address signer) {
        bytes32 initCodeHash = keccak256(signerCreationCode(pubkeySeed, pubkeyRoot));
        signer = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), bytes32(0), initCodeHash)))));
    }

    /**
     * @notice Creates the signer of a public key, unless it is already created.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     * @return signer The address of the signer.
     */
    function createSigner(bytes20 pubkeySeed, bytes20 pubkeyRoot) external returns (address signer) {
        bytes memory initCode = signerCreationCode(pubkeySeed, pubkeyRoot);
        signer = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), bytes32(0), keccak256(initCode))))));
        if (!hasCode(signer)) {
            address created;
            /* solhint-disable no-inline-assembly */
            /// @solidity memory-safe-assembly
            assembly {
                created := create2(0, add(initCode, 0x20), mload(initCode), 0)
            }
            /* solhint-enable no-inline-assembly */
            require(created == signer, "Create2 call failed");
            emit SignerCreated(signer, pubkeySeed, pubkeyRoot);
        }
    }
}
