# Signatures

The Safe supports different types of signatures. All signatures are combined into a single `bytes` and transmitted to the contract when a transaction should be executed.

### Encoding

Each signature has a constant length of 65 bytes. If more data is necessary, it can be appended to the end of concatenated constant data of all signatures. The position is encoded into the constant length data.

Constant part per signature: `{(max) 64-bytes signature data}{1-byte signature type}`

All the signatures are sorted by the signer address and concatenated.

#### ECDSA Signature

`31 > signature type > 26`

To be able to have the ECDSA signature without the need for additional data we use the signature type byte to encode `v`.

**Constant part:**

`{32-bytes r}{32-bytes s}{1-byte v}`

`r`, `s` and `v` are the required parts of the ECDSA signature to recover the signer.

#### `eth_sign` signature

`signature type > 30`

To be able to use `eth_sign` we need to take the parameters `r`, `s` and `v` from calling `eth_sign` and set `v = v + 4`

**Constant part:**

`{32-bytes r}{32-bytes s}{1-byte v}`

`r`, `s` and `v` are the required parts of the ECDSA signature to recover the signer. `v` will be subtracted by `4` to calculate the signature.

#### Contract Signature \(EIP-1271\)

`signature type == 0`

**Constant part:**

`{32-bytes signature verifier}{32-bytes data position}{1-byte signature type}`

**Signature verifier** - Padded address of the contract that implements the EIP-1271 interface to verify the signature

**Data position** - Position of the start of the signature data \(offset relative to the beginning of the signature data\)

**Signature type** - 0

**Dynamic part \(solidity bytes\):**

`{32-bytes signature length}{bytes signature data}`

**Signature data** - Signature bytes that are verified by the signature verifier

The method `signMessage` can be used to mark a message as signed onchain.

#### Pre-Validated Signatures

`signature type == 1`

**Constant Part:**

`{32-bytes hash validator}{32-bytes bound hash}{1-byte signature type}`

**Hash validator** - Padded address of the account that pre-validated the hash that should be validated. The Safe keeps track of all hashes that have been pre-validated. This is done with a **mapping address to mapping of bytes32 to boolean** where it is possible to set a hash as validated by a certain address \(hash validator\). To add an entry to this mapping use `approveHash`. Also, if the validator is the sender of the transaction that executed the Safe transaction, it is **not** required to use `approveHash` to add an entry to the mapping. \(This can be seen in the [Team Edition tests](https://github.com/safe-global/safe-smart-account/blob/v1.0.0/test/gnosisSafeTeamEdition.js)\)

**Bound hash** - Optional. If set to `0`, the signature is not bound to a specific hash. If non-zero, it must be equal to the hash being validated \(`dataHash`\), otherwise the signature check reverts with `GS025`. Setting it to the Safe transaction hash prevents an approval by the executor from being reused for a different hash \(for example, when the same `execTransaction` call is submitted twice and would otherwise execute for the next nonce\).

**Signature type** - 1

#### secp256r1 Signature \(RIP-7212 / EIP-7951\)

`signature type == 2`

**Constant part:**

`{32-bytes signer address}{32-bytes data position}{1-byte signature type}`

**Signer address** - Padded owner address. For a secp256r1 public key `(x, y)`, the address is the last 20 bytes of `keccak256(abi.encodePacked(x, y))`, analogous to `secp256k1` EOAs.

**Data position** - Position of the start of the signature data \(offset relative to the beginning of the signature data\). Just like for contract signatures, it must point past the constant part of all signatures.

**Signature type** - 2

**Dynamic part:**

`{32-bytes r}{32-bytes s}{32-bytes public key x}{32-bytes public key y}`

Unlike contract signatures, the dynamic part has **no** length prefix, since it always has a fixed length of 128 bytes. The signature is verified with the secp256r1 precompile at address `0x100` \(RIP-7212 / EIP-7951\), so it can only be used on chains that support it. Like for `secp256k1` ECDSA signatures, `s` is not required to be in the lower half of the curve order.

### Examples

Assuming that three signatures are required to confirm a transaction where one signer uses an EOA to generate a ECDSA signature, another a contract signature and the last a pre-validated signature:

We assume that the following addresses generate the following signatures:

1. `0x3` \(EOA address\) -&gt; `bde0b9f486b1960454e326375d0b1680243e031fd4fb3f070d9a3ef9871ccfd5` \(r\) + `7d1a653cffb6321f889169f08e548684e005f2b0c3a6c06fba4c4a68f5e00624` \(s\) + `1c` \(v\)
2. `0x1` \(EIP-1271 validator contract address\) -&gt; `0000000000000000000000000000000000000000000000000000000000000001` \(address\) + `00000000000000000000000000000000000000000000000000000000000000c3` \(dynamic position\) + `00` \(signature type\)
    - The contract takes the following `bytes` \(dynamic part\) for verification `00000000000000000000000000000000000000000000000000000000deadbeef`
3. `0x2` \(Validator address\) -&gt; `0000000000000000000000000000000000000000000000000000000000000002` \(address\) +`0000000000000000000000000000000000000000000000000000000000000000` \(bound hash - `0`, i.e. not bound to a specific hash\) + `01` \(signature type\)

The constant parts need to be sorted so that the recovered signers are sorted **ascending** \(natural order\) by address \(not checksummed\).

The signature bytes used for `execTransaction` would therefore be the following:

```text
"0x" +
"000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000c300" + // encoded EIP-1271 signature
"0000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000001" + // encoded pre-validated signature
"bde0b9f486b1960454e326375d0b1680243e031fd4fb3f070d9a3ef9871ccfd57d1a653cffb6321f889169f08e548684e005f2b0c3a6c06fba4c4a68f5e006241c" + // encoded ECDSA signature
"000000000000000000000000000000000000000000000000000000000000000800000000000000000000000000000000000000000000000000000000deadbeef"     // length of bytes + data of bytes
```
