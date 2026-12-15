// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {CodeChecker} from "../common/CodeChecker.sol";
import {ILeanSphincs} from "../interfaces/ILeanSphincs.sol";
import {LeanSphincsSigner} from "./LeanSphincsSigner.sol";

/**
 * @title leanSPHINCS Signer Factory
 * @notice Deploys {LeanSphincsSigner}s with `CREATE2`, so that each leanSPHINCS public key has exactly one signer
 *         address, which can be computed before it is deployed.
 * @dev Only use signers created by this factory as Safe owners: a public key behind two different signer contracts
 *      would count as two owners towards the threshold. The verifier is fixed, so a future verifier (for example, a
 *      precompile) means a new factory, and owners move to its signers with `swapOwner`.
 */
contract LeanSphincsSignerFactory is CodeChecker {
    /**
     * @notice A signer was created.
     * @param signer The address of the signer.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     */
    event SignerCreated(address indexed signer, bytes18 pubkeySeed, bytes18 pubkeyRoot);

    /**
     * @notice The leanSPHINCS verifier of the signers.
     */
    ILeanSphincs public immutable VERIFIER;

    /**
     * @param verifier The leanSPHINCS verifier of the signers.
     */
    constructor(ILeanSphincs verifier) {
        VERIFIER = verifier;
    }

    /**
     * @notice Returns the address of the signer of a public key, whether or not it is already created.
     * @dev The salt is zero: the public key and the verifier are constructor arguments, so they are part of the
     *      init code, and its hash already determines the address.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     * @return signer The address of the signer.
     */
    function getSigner(bytes18 pubkeySeed, bytes18 pubkeyRoot) public view returns (address signer) {
        bytes32 initCodeHash = keccak256(
            abi.encodePacked(type(LeanSphincsSigner).creationCode, abi.encode(VERIFIER, pubkeySeed, pubkeyRoot))
        );
        signer = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), bytes32(0), initCodeHash)))));
    }

    /**
     * @notice Creates the signer of a public key, unless it is already created.
     * @param pubkeySeed The first half of the public key, `PK.seed`.
     * @param pubkeyRoot The second half of the public key, `PK.root`.
     * @return signer The address of the signer.
     */
    function createSigner(bytes18 pubkeySeed, bytes18 pubkeyRoot) external returns (address signer) {
        signer = getSigner(pubkeySeed, pubkeyRoot);
        if (!hasCode(signer)) {
            new LeanSphincsSigner{salt: bytes32(0)}(VERIFIER, pubkeySeed, pubkeyRoot);
            emit SignerCreated(signer, pubkeySeed, pubkeyRoot);
        }
    }
}
