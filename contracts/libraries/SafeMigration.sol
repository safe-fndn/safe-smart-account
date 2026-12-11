// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {CodeChecker} from "./../common/CodeChecker.sol";
import {ISafe} from "./../interfaces/ISafe.sol";
import {SafeStorage} from "./../libraries/SafeStorage.sol";

/**
 * @title Migration Contract for Safe Upgrade
 * @notice This is a generic contract that facilitates Safe and SafeL2 proxy contracts to migrate their singleton address.
 *         The supported target Safe version is immutable and set in the constructor during the deployment of the contract.
 *         This contract also supports migration with fallback handler update.
 * @dev IMPORTANT: The library is intended to be used with the Safe standard proxy that stores the singleton address
 *      at the storage slot 0. Use at your own risk with custom proxy implementations. The contract will allow invocations
 *      to the migration functions only via delegatecall.
 * @author @safe-global/safe-protocol
 */
contract SafeMigration is SafeStorage, CodeChecker {
    /**
     * @notice Address of this contract.
     */
    address public immutable MIGRATION_SINGLETON;
    /**
     * @notice Address of the Safe singleton implementation.
     */
    address public immutable SAFE_SINGLETON;
    /**
     * @notice Address of the Safe singleton (L2) implementation.
     */
    address public immutable SAFE_L2_SINGLETON;
    /**
     * @notice Address of the fallback handler.
     */
    address public immutable SAFE_FALLBACK_HANDLER;

    /**
     * @notice Event indicating a change of a singleton address. Named "master copy" here for legacy reasons.
     * @param singleton New master copy address.
     */
    event ChangedMasterCopy(address singleton);

    /**
     * @notice Modifier to make a function callable via `DELEGATECALL` only.
     * If the function is called via a regular `CALL`, it will revert.
     */
    modifier onlyDelegateCall() {
        require(address(this) != MIGRATION_SINGLETON, "Migration should only be called via delegatecall");
        _;
    }

    /**
     * @notice Safe migration constructor.
     * @param safeSingleton Address of the Safe singleton implementation.
     * @param safeL2Singleton Address of the SafeL2 singleton implementation.
     * @param fallbackHandler Address of the fallback handler implementation.
     */
    constructor(address safeSingleton, address safeL2Singleton, address fallbackHandler) {
        MIGRATION_SINGLETON = address(this);

        require(hasCode(safeSingleton), "Safe Singleton is not deployed");
        require(hasCode(safeL2Singleton), "Safe Singleton (L2) is not deployed");
        require(hasCode(fallbackHandler), "fallback handler is not deployed");

        SAFE_SINGLETON = safeSingleton;
        SAFE_L2_SINGLETON = safeL2Singleton;
        SAFE_FALLBACK_HANDLER = fallbackHandler;
    }

    /**
     * @notice Migrate the Safe contract to a new Safe Singleton implementation.
     */
    function migrateSingleton() public onlyDelegateCall {
        singleton = SAFE_SINGLETON;
        emit ChangedMasterCopy(SAFE_SINGLETON);
    }

    /**
     * @notice Migrate to Safe Singleton and set the fallback handler. This function is intended to be used when migrating
     *         a Safe to a version which also requires updating fallback handler.
     */
    function migrateWithFallbackHandler() external onlyDelegateCall {
        migrateSingleton();
        ISafe(payable(address(this))).setFallbackHandler(SAFE_FALLBACK_HANDLER);
    }

    /**
     * @notice Migrate the Safe contract to a new Safe Singleton (L2) implementation.
     */
    function migrateL2Singleton() public onlyDelegateCall {
        singleton = SAFE_L2_SINGLETON;
        emit ChangedMasterCopy(SAFE_L2_SINGLETON);
    }

    /**
     * @notice Migrate to Safe Singleton (L2) and set the fallback handler. This function is intended to be used when migrating
     *         a Safe to a version which also requires updating fallback handler.
     */
    function migrateL2WithFallbackHandler() external onlyDelegateCall {
        migrateL2Singleton();
        ISafe(payable(address(this))).setFallbackHandler(SAFE_FALLBACK_HANDLER);
    }
}
