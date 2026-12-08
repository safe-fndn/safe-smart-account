// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

import {ErrorMessage} from "../common/ErrorMessage.sol";
// solhint-disable-next-line no-unused-import
import {REENTRANCY_GUARD_STORAGE_SLOT} from "../libraries/SafeStorage.sol";

/**
 * @title Reentrancy Guard
 * @notice Prevents reentrant calls to functions marked as non-reentrant.
 * @dev The guard status is kept in a dedicated storage slot instead of transient storage, as the contracts are compiled
 *      for EVM versions that do not support it. The status is initialized to a non-zero value on setup, and is never
 *      reset to zero. This way, entering a non-reentrant function only changes a non-zero storage value, which is much
 *      cheaper than setting a zero value and benefits from refunds when it is reset at the end of the call. Initializing
 *      the status on setup also makes the gas costs of the first transaction predictable, as it does not pay for setting
 *      a zero storage slot.
 *      Note that a zero status is also considered "not entered". Safes that were upgraded from older versions never ran
 *      the setup with the reentrancy guard, so their status is zero until their first transaction. Treating zero as
 *      "not entered" supports such Safes without any special migration logic.
 */
abstract contract ReentrancyGuard is ErrorMessage {
    /**
     * @dev Status value of the guard while no non-reentrant function is being executed.
     */
    uint256 private constant NOT_ENTERED = 1;

    /**
     * @dev Status value of the guard while a non-reentrant function is being executed.
     */
    uint256 private constant ENTERED = 2;

    /**
     * @dev Setup function to initialize the reentrancy guard status.
     */
    function setupReentrancyGuard() internal {
        /* solhint-disable no-inline-assembly */
        /// @solidity memory-safe-assembly
        assembly {
            sstore(REENTRANCY_GUARD_STORAGE_SLOT, NOT_ENTERED)
        }
        /* solhint-enable no-inline-assembly */
    }

    /**
     * @dev Enter a non-reentrant function, reverting if one is already being executed.
     */
    function enterNonReentrant() private {
        uint256 status;
        /* solhint-disable no-inline-assembly */
        /// @solidity memory-safe-assembly
        assembly {
            status := sload(REENTRANCY_GUARD_STORAGE_SLOT)
        }
        /* solhint-enable no-inline-assembly */
        // Only revert for the `ENTERED` status: a zero status (from Safes upgraded from older versions) is also "not entered".
        if (status == ENTERED) revertWithError("GS014");
        /* solhint-disable no-inline-assembly */
        /// @solidity memory-safe-assembly
        assembly {
            sstore(REENTRANCY_GUARD_STORAGE_SLOT, ENTERED)
        }
        /* solhint-enable no-inline-assembly */
    }

    /**
     * @dev Exit a non-reentrant function.
     */
    function exitNonReentrant() private {
        /* solhint-disable no-inline-assembly */
        /// @solidity memory-safe-assembly
        assembly {
            sstore(REENTRANCY_GUARD_STORAGE_SLOT, NOT_ENTERED)
        }
        /* solhint-enable no-inline-assembly */
    }

    /**
     * @notice Ensure that a function is not reentered.
     * @dev This modifier reverts with `GS014` if the function, or any other function with this modifier, is called
     *      while one of them is already being executed.
     */
    modifier nonReentrant() {
        // Modifiers are copied around during compilation. These are function calls to minimise the bytecode size.
        enterNonReentrant();
        _;
        exitNonReentrant();
    }
}
