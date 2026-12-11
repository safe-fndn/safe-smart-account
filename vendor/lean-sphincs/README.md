# leanSPHINCS verifier

This directory contains code vendored from [ethereum/lean-sphincs](https://github.com/ethereum/lean-sphincs). It is **not** part of the Safe Smart Account code base and is **not** covered by its LGPL-3.0 license: it is licensed under either of [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option, as in the upstream repository.

| File                  | Upstream file             | Upstream commit                                                                            |
| --------------------- | ------------------------- | ------------------------------------------------------------------------------------------ |
| `src/LeanSphincs.sol` | `evm/src/LeanSphincs.sol` | [`dbf0510`](https://github.com/ethereum/lean-sphincs/tree/dbf0510/evm/src/LeanSphincs.sol) |

`src/LeanSphincs.sol` is copied verbatim and must not be modified.

## Build

The verifier is compiled with its upstream compiler settings (from `evm/foundry.toml`: Solidity 0.8.39, `viaIR`, optimizer with 1,000,000 runs, `cancun` EVM version), not the Safe Smart Account ones, so that the bytecode, including the metadata hash, is identical to the official build. A `CREATE2` deployment through the deterministic deployment factory then has the same address whether it is deployed from the upstream repository or from this one.

The metadata hash includes the source unit name, which is `src/LeanSphincs.sol` in the upstream Foundry project. The verifier is compiled under that name with a Hardhat remapping from `src/LeanSphincs.sol` to this directory (see `hardhat.config.ts`). Hardhat applies its remappings when reading the files, without passing them to `solc`, so they are not part of the metadata. The test in `test/signers/LeanSphincs.spec.ts` checks that the init code hash matches the official build.

## Updating

1. Copy the files from the new upstream commit, and update the commit in this README.
2. Update the compiler settings in `hardhat.config.ts` if `evm/foundry.toml` changed.
3. Run `forge build` in the upstream `evm` directory, and update the init code hash in `test/signers/LeanSphincs.spec.ts` to the `keccak256` of `out/LeanSphincs.sol/LeanSphincs.json`'s `bytecode`.
