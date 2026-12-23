# leanSPHINCS verifier

This directory contains code vendored from [ethereum/lean-sphincs](https://github.com/ethereum/lean-sphincs). It is **not** part of the Safe Smart Account code base and is **not** covered by its LGPL-3.0 license: it is licensed under either of [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option, as in the upstream repository.

| File                       | Upstream file                           | Upstream version                                                                                                  |
| -------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `leansphincs_initcode.hex` | `evm/bytecode/leansphincs_initcode.hex` | [`v0.2` (`395169f`)](https://github.com/ethereum/lean-sphincs/tree/395169f/evm/bytecode/leansphincs_initcode.hex) |

`leansphincs_initcode.hex` is copied verbatim and must not be modified.

## Bytecode

The upstream verifier is written in [geas](https://github.com/fjl/geas) assembly (`evm/asm`), not Solidity. `leansphincs_initcode.hex` is its init code: a minimal constructor followed by the runtime code. It is vendored as is, without the source, and deployed with `CREATE2` through the deterministic deployment factory (see `src/deploy/deploy_signers.ts`), so that the verifier has the same address as any other deployment of the official init code through that factory with the same salt. Its runtime code uses `PUSH0`, so it requires the Shanghai hard fork.

The verifier implements `verify(bytes pk, bytes message, bytes sig)`, described by the `ILeanSphincs` interface in `contracts/interfaces`. It only accepts the canonical ABI encoding of the call, which Solidity callers always produce, and reverts for any other calldata, including arguments of the wrong length.

As there is no source, the verifier is not verified on Etherscan or Sourcify. The test in `test/signers/LeanSphincs.spec.ts` checks that the init code hash and the runtime code hash match the official build.

## Updating

1. Copy `evm/bytecode/leansphincs_initcode.hex` from the new upstream commit to `leansphincs_initcode.hex`, and update the commit in this README.
2. Update the init code hash in `test/signers/LeanSphincs.spec.ts` to the `keccak256` of `leansphincs_initcode.hex`, and the runtime code hash to the `keccak256` of `evm/bytecode/leansphincs.hex` (the `RUNTIME_CODEHASH` of `evm/src/LeanSphincs.sol`).
3. Update `ILeanSphincs` if the upstream interface (`evm/src/ILeanSphincs.sol`) changed.
