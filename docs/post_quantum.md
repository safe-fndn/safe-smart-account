# Post-Quantum Security

This document describes which parts of a Safe are not secure against an attacker with a cryptographically relevant quantum computer, how ECDSA owners affect the security of a Safe against such an attacker, and how to use post-quantum leanSPHINCS owners.

## Threat model

A quantum attacker can forge signatures for any elliptic curve signature scheme, in particular ECDSA over secp256k1 (Ethereum EOAs) and P-256 (for example passkeys), and break the other elliptic curve based primitives (such as BN254 and BLS12-381). Hash functions such as `keccak256` and SHA-256 are assumed to remain secure.

In particular, a quantum attacker can sign transactions and messages on behalf of any EOA controlled by a secp256k1 key whose public key is known. The public key can be recovered from any signature made with the key, so it is known for any such EOA that has sent a transaction, or signed a Safe transaction or a Safe message.

We also assume that the attacker can compute the private key from a public key quickly enough to use it before the signature that revealed the public key is used: in the time between an EVM transaction, Safe transaction or Safe message being signed and it being executed or verified on-chain, the attacker can compute the private key and front-run it with transactions or signatures of their own. This means that keeping public keys unrevealed until they are used, for example by using a fresh EOA for each transaction or message, is not secure under this threat model, even though such an attack may only become practical in the distant future.

## What is not secure against a quantum attacker

- **ECDSA and `eth_sign` owner signatures**: these signatures are verified with the `ecrecover` precompile, so a quantum attacker can forge them for any owner whose public key is known.
- **Approved hashes** (`v = 1`): a hash is approved by an owner being the caller (`msg.sender`), either of `execTransaction` or of `approveHash`, so an approval is only as secure as the owner that makes the call. An approval by an EOA controlled by a secp256k1 key can be forged.
- **Off-chain message signatures**: `CompatibilityFallbackHandler`, and `ExtensibleFallbackHandler` with the `OwnerSignatureVerifier`, verify off-chain message signatures with the owners of the Safe, so they are exactly as secure as the owner signatures and approved hashes they accept.
- **Modules and guards**: a module can execute any transaction without owner signatures, and a guard can block any transaction. A Safe is only as secure as its modules and guards, and any accounts that control them: for example, a quantum attacker can take over a Safe through a module that is controlled by an EOA with a secp256k1 key, or lock it through such a guard. Module transactions don't go through the transaction guard, so a transaction guard (for example, one that requires a post-quantum co-signer) does not restrict them.
- **The deployment factory**: the contracts are deployed through the [EIP-7997](https://eips.ethereum.org/EIPS/eip-7997) deterministic deployment factory, whose keyless deployment transaction is signed with secp256k1. On networks where the factory is not a predeploy and not yet deployed, a quantum attacker could deploy a different contract at its address. Only use the deployments on networks where the factory is a predeploy or was already deployed (see the [README](../README.md#deterministic-deployment-factory)).

## Owners and threshold

A quantum attacker can forge the signatures of all ECDSA owners of a Safe (for example, an EOA controlled by a secp256k1 key), so these owners don't add any security against such an attacker: they count towards the threshold for the attacker. For example, a quantum attacker can take over a 2-of-3 Safe with one ECDSA owner by compromising any one of its two other owners.

The ECDSA signature paths remain supported, so that existing Safes keep working and can replace their ECDSA owners with post-quantum owners over time.

## leanSPHINCS owners

[leanSPHINCS](https://github.com/ethereum/lean-sphincs) is a hash-based (post-quantum) signature scheme. The `LeanSphincs` verifier is deployed from the bytecode of the official repository (see [`vendor/lean-sphincs`](../vendor/lean-sphincs/README.md)), and `LeanSphincsSigner` is an EIP-1271 signer for a leanSPHINCS public key that can be added as an owner of a Safe v1.3.0 or later.

### Adding a leanSPHINCS owner

1. Generate a leanSPHINCS key pair off-chain. The public key consists of two 20-byte halves, `PK.seed` and `PK.root`.
2. Create the signer with `LeanSphincsSignerFactory.createSigner(pubkeySeed, pubkeyRoot)`. Its address can be computed before it is created with `getSigner(pubkeySeed, pubkeyRoot)`.
3. Add the signer address as an owner of the Safe, for example with `addOwnerWithThreshold` or `swapOwner`.

Only use signers created by the `LeanSphincsSignerFactory` as Safe owners, as it ensures that there is only one signer for each public key.

A signer holds no funds and cannot execute transactions, so it can't approve hashes with `approveHash`: it can only sign with contract signatures.

### Signing

leanSPHINCS signs 40-byte messages. A `LeanSphincsSigner` accepts leanSPHINCS signatures of the 32-byte hash to sign, followed by 8 zero bytes (its `MESSAGE_SUFFIX` constant).

The leanSPHINCS signature is encoded as a contract signature (`v = 0`, see [Signatures](signatures.md#contract-signature-eip-1271)), where:

- the signature verifier is the address of the signer, and
- the signature data is the 6,772-byte leanSPHINCS signature of the Safe transaction or Safe message hash followed by `MESSAGE_SUFFIX`.

Verifying a leanSPHINCS signature costs about 87,000 gas of execution, in addition to the calldata cost of the 6,772-byte signature, which must be accounted for in `baseGas` and in the gas limit of the transaction. It does not affect `safeTxGas`, which only covers the execution of the Safe transaction itself (see [`safeTxGas`](safe_tx_gas.md)).

### Message signatures on Safe v1.3.0

leanSPHINCS signers are contract owners: unlike for ECDSA owners, the v1.3.0 `CompatibilityFallbackHandler` does not include the Safe's domain separator in the data that contract owners sign for EIP-1271 message signatures. A message signature from a leanSPHINCS signer can therefore be reused for any other Safe that uses this fallback handler, on any chain, where the signer meets the threshold. To ensure that message signatures are bound to the Safe, use Safe v1.4.1 or newer, or the v1.4.1 `CompatibilityFallbackHandler` on Safe v1.3.0, when using a leanSPHINCS signer as an owner. Transaction signatures are not affected.
