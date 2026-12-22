## Safe Protocol

The Safe Protocol is a non-custodial set of smart contracts that allows users to create programmable multi-signature accounts that require multiple parties to authorize transactions. This provides an added layer of security and reduces the risk of funds being lost or stolen compared to regular EOA accounts.

### Basic flows:

**Deploying a Safe account**

- A user creates a Safe account by deploying a Proxy contract pointing to the Safe implementation contract. The implementation itself is Proxy-agnostic.
- The user configures the Safe wallet by setting the number of required signatures and the list of owners.

**Executing a transaction**

- To sign a transaction, the user generates a Safe transaction hash using the EIP-712 typed structured data hashing scheme.
- The required amount of parties sign it either with a private key, onchain approval, or a smart contract wallet
- The user submits the transaction to the Safe account onchain.

**Updating the owner structure or policies**

- The implementation contract has self-authorised (can be called by the Safe account itself) methods to update the owner structure or policies of the Safe account.

**Signing a message**
The message can be signed in two ways: onchain and offchain.

- Onchain signing:
    - The user generates a Safe message hash using the EIP-712 typed structured data hashing scheme.
    - The user submits a delegatecall transaction to `SignMessageLib` contract to mark the hash as signed.
    - The hash now can be verified through the EIP-1271 interface.
- Offchain signing:
    - The user generates a Safe message hash using the EIP-712 typed structured data hashing scheme.
    - The user signs the message hash with a private key or a smart contract wallet.
    - The signature now can be verified through the EIP-1271 interface, if the fallback handler supports off-chain owner signatures.

Which of these are supported depends on the fallback handler of the Safe:

| Fallback handler               | Onchain signing | Offchain signing                                                                                                                                                                  |
| ------------------------------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MinimalFallbackHandler`       | Yes             | No                                                                                                                                                                                |
| `CompatibilityFallbackHandler` | Yes             | Yes                                                                                                                                                                               |
| `ExtensibleFallbackHandler`    | Yes             | Only for EIP-712 domains with the `OwnerSignatureVerifier` set as domain verifier, with the owner signatures wrapped in the `safeSignature(bytes32,bytes32,bytes,bytes)` envelope |

Offchain owner signatures never go through a Safe transaction, so they bypass any checks the Safe enforces on its transactions \(for example a transaction guard\).

### Advanced features

#### Modules

Modules add additional functionalities to the Safe Smart Account contracts. They are smart contracts that implement the Safe’s functionality while separating module logic from the Safe’s core contract.

A basic Safe does not require any modules. Adding and removing a module is a Safe transaction, and requires the same threshold of owner confirmations as any other transaction. Events are emitted whenever a module is added or removed and also whenever a module transaction succeeds or fails.

> ⚠️ WARNING: Modules are a security risk since they can execute arbitrary transactions,
> so only trusted and audited modules should be added to a Safe. A malicious module can completely take over a Safe

#### Transaction guards

Transaction guards can make checks before and after a Safe transaction.
The pre-transaction check can, for example, validate all parameters of the transaction before execution. The post-transaction check can, for example, perform checks on the final state of the Safe.

Specifically, `Safe.execTransaction` executes hooks and state transitions in the following order:

1. `checkTransaction` (pre-execution guard check)
2. `execute` (outer Safe transaction call)
3. `handlePayment` (gas refund to `refundReceiver` or `tx.origin`, if `gasPrice > 0`)
4. `checkAfterExecution` (post-execution guard check)

Because `checkAfterExecution` runs last, it observes the **final** onchain state after both the outer transaction and any gas refund payment, including state changes made by refund-reentrant inner transactions (such as a contract `refundReceiver` triggering a nested owner-signed `execTransaction` during the refund callback). For example, if a guard enforces a minimum balance floor in `checkAfterExecution` and transaction `tx1` spends below that floor, a `refundReceiver` that executes a pre-signed top-up transaction `tx2` during `handlePayment` causes `tx1`'s `checkAfterExecution` to read the final topped-up balance and pass. Guard authors who assume `checkAfterExecution` observes only the outer transaction's effects — or who must prohibit nested execution — should enforce explicit reentrancy protection across `checkTransaction` and `checkAfterExecution` (see `ReentrancyTransactionGuard` in `contracts/examples/guards/ReentrancyTransactionGuard.sol`).

> ⚠️ IMPORTANT: Since a guard has full power to block Safe transaction execution,
> a broken guard can cause a denial of service for the Safe. Make sure to carefully audit the guard code and design recovery mechanisms.

### Technical Overview

#### Safe Domain Separator

```js
DomainSeparator {
    uint256 chainId;
    address verifyingContract;
}
```

The domain includes the chainId and the address of the Safe account to prevent replay attacks across chains/safes.

#### Safe Transaction

The Safe transaction is defined by the following EIP-712 typed structured data:

```js
SafeTx {
    address to;
    uint256 value;
    bytes data;
    Enum.Operation operation;
    uint256 safeTxGas;
    uint256 baseGas;
    uint256 gasPrice;
    address gasToken;
    address refundReceiver;
    uint256 nonce;
}
```

- to: address of the account to which the transaction is being sent
- value: value in wei to be sent with the transaction
- data: data to be sent with the transaction
- operation: type of operation (0: CALL, 1: DELEGATECALL)
- safeTxGas: gas that should be used for the Safe transaction
- baseGas: gas costs for data that needs to be paid for by the Safe regardless of the used gas amount
- gasPrice: gas price that should be used for the payment calculation
- gasToken: token address (or 0 if ETH) that is used for the payment
- refundReceiver: address of receiver of gas payment (or 0 if tx.origin)
- nonce: unique number to make sure this transaction can only be executed once

#### Safe Transaction Hash

The Safe transaction hash is generated by hashing the Safe transaction with the EIP-712 typed structured data hashing scheme.

#### Safe Transaction Signature

A Safe transaction signature is generated by signing the Safe transaction hash.

To learn more about supported signature formats, please refer to the [Signatures](./signatures.md) documentation.

#### Safe Transaction Gas

For a detailed description of the Safe transaction gas, please refer to the [safeTxGas](./safe_tx_gas.md) documentation.

#### Safe Message

The Safe message is defined by the following EIP-712 typed structured data:

```js
SafeMessage {
    bytes message;
}
```

#### Owner Management

Owners are managed in the `OwnerManager` contract. It uses a linked list to store the owners because the EVM bytecode `solc` generates for a dynamic array is not the most efficient.

The linked list head and tail are the 0x1 address. The head and tail are never removed from the list. The head and tail are never owners.

#### Module Management

Modules are managed in the `ModuleManager` contract. It uses a linked list to store the modules because the EVM bytecode `solc` generates for a dynamic array is not the most efficient.

The linked list head and tail are the 0x1 address. The head and tail are never removed from the list. The head and tail are never modules.

#### Transaction execution

The method `execTransaction` in the Safe.sol contract is the main entry point for executing transactions.
It takes the transaction parameters and nonce/chain ID from the chain, generates the Safe transaction hash and verifies the signatures.

If a transaction guard is set, it forwards the transaction to the guard for additional checks. If the guard check passes, it executes the transaction. After the transaction is executed, it forwards the hash and success boolean to the guard.

If the `gasPrice` of the Safe transaction is greater than 0, the Safe will refund the gas costs to the refund receiver. If the refund receiver is set to 0, the Safe will refund the gas costs to the tx.origin.

#### Fallback contract

A Fallback contract contains logic outside of the scope of the core Safe Smart Account, such as the token callback logic and/or logic that didn't fit into the core contracts because of bytecode size limitations.

**How call forwarding works**

When an unknown function selector is received by the Safe, the `FallbackManager` forwards the call to the configured fallback handler via the `CALL` opcode. The original caller's address is appended (non-padded) as the last 20 bytes of calldata before forwarding; fallback handlers that extend `HandlerContext` can recover this address via `_msgSender()` (following the [ERC-2771](https://eips.ethereum.org/EIPS/eip-2771) convention).

Calls with empty calldata are not forwarded to the fallback handler: they are handled by the Safe's `receive` function, which accepts native currency and emits a `SafeReceived` event.

**Why `CALL` instead of `DELEGATECALL`**

`CALL` means the handler executes in its own storage context — it cannot read or write Safe storage directly. `DELEGATECALL` would run the handler's code inside the Safe's storage context, giving it unrestricted write access to every Safe state variable (owners, threshold, modules, guards). Using `CALL` is therefore a deliberate security boundary that isolates handler logic from core Safe state. Modules already support `DELEGATECALL` for cases where extending Safe storage is intentional and has been explicitly authorised by the owners.

**Security implications of `msg.sender` rewriting**

Inside the handler's call frame, `msg.sender` is the Safe's own address — not the original external caller. This has an important consequence: if the fallback handler is set to a contract that uses `msg.sender` for authorisation (e.g. an ERC-20 token), any external account can trigger operations on behalf of the Safe through the fallback path.

> ⚠️ WARNING: Only set purpose-built, audited contracts as fallback handlers. Verify that the handler does not expose state-changing entry points that authorise callers solely based on `msg.sender` A malicious or carelessly written fallback handler can drain Safe assets or manipulate Safe-held positions in DeFi protocols.
