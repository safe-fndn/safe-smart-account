// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.7.0 <0.9.0;

/**
 * @title Code Checker
 * @notice Checks whether accounts have code.
 */
abstract contract CodeChecker {
    /**
     * @notice Checks whether an account has code.
     * @dev This function relies on the `EXTCODESIZE` assembly opcode to determine whether an address has code.
     *      It does not reliably determine whether or not an address is a smart contract or an EOA: a contract has no
     *      code during its construction, and an EOA with an EIP-7702 delegation has code.
     * @param account The address of the account to be checked.
     * @return A boolean value indicating whether the address has code (true) or not (false).
     */
    function hasCode(address account) internal view returns (bool) {
        uint256 size;
        /* solhint-disable no-inline-assembly */
        /// @solidity memory-safe-assembly
        assembly {
            size := extcodesize(account)
        }
        /* solhint-enable no-inline-assembly */

        return size > 0;
    }
}
