import { expect } from "chai";
import hre from "hardhat";
import {
    getExtensibleFallbackHandler,
    getLeanSphincsSignerFactory,
    getMinimalFallbackHandler,
    getMock,
    getMultiSendCallOnly,
    getOwnerSignatureVerifier,
    getSafe,
    getSignMessageLib,
} from "../utils/setup";
import { leanSphincsKey } from "../utils/leanSphincs";
import { encodeCustomVerifier } from "../utils/extensible";
import {
    buildContractCall,
    buildSafeTransaction,
    buildSignatureBytes,
    buildContractSignature,
    calculateSafeDomainSeparator,
    calculateSafeMessageHash,
    calculateSafeTransactionHash,
    EIP712_SAFE_TX_TYPE,
    executeTx,
    executeTxWithSigners,
    SafeTransaction,
    signHash,
} from "../../src/utils/execution";
import { buildMultiSendSafeTx } from "../../src/utils/multisend";
import { chainId } from "../utils/encoding";

// An example of a post-quantum (PQ) ready Safe with the `CoSignerGuard`: the Safe keeps its ECDSA owners, and every
// transaction must also be co-signed by a co-signer Safe. The co-signer Safe is a 1-of-n Safe whose owners are the
// leanSPHINCS signers of each owner of the Safe, so each owner also holds a PQ key for the final co-signature. An
// attacker that can forge ECDSA signatures cannot execute transactions without one of the PQ keys.
//
// The Safe uses the `MinimalFallbackHandler`, so it doesn't accept off-chain owner signatures for EIP-1271 messages:
// messages are signed with `SignMessageLib` in a Safe transaction, which needs the PQ co-signature like any other.
//
// The co-signer Safe uses the `ExtensibleFallbackHandler` with the `OwnerSignatureVerifier` enabled for the domain of
// the Safe, so that its owners can co-sign the Safe's transactions off-chain.
//
// Note that the `CoSignerGuard` is an example: it is not audited, and not intended for use in production. The Safe
// policy engine guard (<https://github.com/safe-research/policy-engine>), configured with a single co-signer fallback
// policy, can be used as an audited alternative.
describe("Safe with a post-quantum co-signer", () => {
    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        const [user1, user2] = await hre.ethers.getSigners();
        const cid = await chainId();

        // Each leanSPHINCS public key has a canonical signer, created by the signer factory.
        const signerFactory = await getLeanSphincsSignerFactory();
        const pqOwner = async (seed: string) => {
            const key = await leanSphincsKey(hre.ethers.id(seed));
            const pubkey = [hre.ethers.dataSlice(key.P, 0, 18), hre.ethers.dataSlice(key.root, 0, 18)] as const;
            await signerFactory.createSigner(...pubkey);
            const signer = await hre.ethers.getContractAt("LeanSphincsSigner", await signerFactory.getSigner(...pubkey));
            const suffix = await signer.MESSAGE_SUFFIX();
            const address = await signer.getAddress();
            return {
                address,
                // A leanSPHINCS owner signs the hash followed by the message suffix, as a contract signature (`v = 0`).
                sign: async (hash: string) => buildContractSignature(address, await key.sign(hre.ethers.concat([hash, suffix]))),
            };
        };
        // The PQ keys of `user1` and `user2`.
        const pq1 = await pqOwner("PQ key of user 1");
        const pq2 = await pqOwner("PQ key of user 2");

        const minimalHandler = await getMinimalFallbackHandler();
        const safe = await getSafe({
            owners: [user1.address, user2.address],
            threshold: 1,
            fallbackHandler: await minimalHandler.getAddress(),
        });
        const safeAddress = await safe.getAddress();

        // The co-signer Safe, with the `OwnerSignatureVerifier` enabled for the domain of the Safe (in a transaction
        // signed by one of its PQ owners).
        const extensibleHandler = await getExtensibleFallbackHandler();
        const coSigner = await getSafe({
            owners: [pq1.address, pq2.address],
            threshold: 1,
            fallbackHandler: await extensibleHandler.getAddress(),
        });
        const coSignerAddress = await coSigner.getAddress();
        const coSignerHandler = extensibleHandler.attach(coSignerAddress) as typeof extensibleHandler;
        const domainSeparator = calculateSafeDomainSeparator(safeAddress, cid);
        const setDomainVerifier = await buildContractCall(
            coSignerHandler,
            "setDomainVerifier",
            [domainSeparator, await (await getOwnerSignatureVerifier()).getAddress()],
            await coSigner.nonce(),
        );
        await executeTx(coSigner, setDomainVerifier, [
            await pq1.sign(calculateSafeTransactionHash(coSignerAddress, setDomainVerifier, cid)),
        ]);

        // Enable the guard and set the co-signer in a single transaction.
        const guard = await (await hre.ethers.getContractFactory("CoSignerGuard")).deploy();
        const configure = await buildMultiSendSafeTx(
            await getMultiSendCallOnly(),
            [
                await buildContractCall(safe, "setGuard", [await guard.getAddress()], 0),
                await buildContractCall(guard, "setCoSigner", [coSignerAddress], 0),
            ],
            await safe.nonce(),
        );
        await executeTxWithSigners(safe, configure, [user1]);

        // The co-signature of a Safe transaction: a PQ owner of the co-signer Safe signs the Safe transaction hash as
        // a `SafeMessage` of the co-signer Safe, wrapped in the `safeSignature` envelope for the domain of the Safe.
        const coSign = async (owner: { sign: typeof pq1.sign }, tx: SafeTransaction) => {
            const safeTxHash = calculateSafeTransactionHash(safeAddress, tx, cid);
            const encoded = hre.ethers.TypedDataEncoder.from(EIP712_SAFE_TX_TYPE).encodeData("SafeTx", tx);
            const typeHash = hre.ethers.dataSlice(encoded, 0, 32);
            const encodeData = hre.ethers.dataSlice(encoded, 32);
            const signatures = buildSignatureBytes([await owner.sign(calculateSafeMessageHash(coSignerAddress, safeTxHash, cid))]);
            const [dataHash, coSignature] = encodeCustomVerifier(encodeData, domainSeparator, typeHash, signatures);
            expect(dataHash).to.eq(safeTxHash);
            return coSignature;
        };

        // Executes a Safe transaction signed by an ECDSA owner, with the co-signature appended as a signature
        // extension: `{owner signatures}{co-signature}{uint256 co-signature length}{bytes32 TYPE_HASH}`.
        const execute = async (tx: SafeTransaction, owner: typeof user1, coSignature?: string) => {
            const ownerSignature = buildSignatureBytes([await signHash(owner, calculateSafeTransactionHash(safeAddress, tx, cid))]);
            const signatures =
                coSignature === undefined
                    ? ownerSignature
                    : hre.ethers.concat([
                          ownerSignature,
                          coSignature,
                          hre.ethers.toBeHex(hre.ethers.dataLength(coSignature), 32),
                          await guard.TYPE_HASH(),
                      ]);
            return safe.execTransaction(
                tx.to,
                tx.value,
                tx.data,
                tx.operation,
                tx.safeTxGas,
                tx.baseGas,
                tx.gasPrice,
                tx.gasToken,
                tx.refundReceiver,
                signatures,
            );
        };

        return {
            safe,
            // The Safe answers EIP-1271 through its fallback handler.
            validator: minimalHandler.attach(safeAddress) as typeof minimalHandler,
            guard,
            mock: await getMock(),
            signMessageLib: await getSignMessageLib(),
            users: [user1, user2],
            pq1,
            pq2,
            coSign,
            execute,
        };
    });

    describe("transactions", () => {
        const mockCall = async () => {
            const { safe, mock } = await setupTests();
            return buildSafeTransaction({ to: await mock.getAddress(), data: "0xbaddad42", nonce: await safe.nonce() });
        };

        it("execute when co-signed with the PQ key of the owner", async () => {
            const {
                safe,
                users: [user1],
                pq1,
                coSign,
                execute,
            } = await setupTests();
            const tx = await mockCall();
            await expect(execute(tx, user1, await coSign(pq1, tx))).to.emit(safe, "ExecutionSuccess");
        });

        it("execute when co-signed with the PQ key of another owner", async () => {
            const {
                safe,
                users: [user1],
                pq2,
                coSign,
                execute,
            } = await setupTests();
            const tx = await mockCall();
            await expect(execute(tx, user1, await coSign(pq2, tx))).to.emit(safe, "ExecutionSuccess");
        });

        it("do not execute without a co-signature", async () => {
            const {
                users: [user1],
                execute,
            } = await setupTests();
            await expect(execute(await mockCall(), user1)).to.be.revertedWith("missing co-signature");
        });

        it("do not execute when co-signed with an ECDSA key", async () => {
            const {
                users: [user1],
                coSign,
                execute,
            } = await setupTests();
            const tx = await mockCall();
            const ecdsaCoSigner = { sign: (hash: string) => signHash(user1, hash) };
            await expect(execute(tx, user1, await coSign(ecdsaCoSigner, tx))).to.be.revertedWith("invalid co-signature");
        });

        it("do not execute when co-signed for another transaction", async () => {
            const {
                users: [user1],
                pq1,
                coSign,
                execute,
            } = await setupTests();
            const tx = await mockCall();
            await expect(execute(tx, user1, await coSign(pq1, { ...tx, data: "0xdeadbeef" }))).to.be.revertedWith("invalid co-signature");
        });

        it("need a co-signature to remove the guard", async () => {
            const {
                safe,
                users: [user1],
                pq1,
                coSign,
                execute,
            } = await setupTests();
            const tx = await buildContractCall(safe, "setGuard", [hre.ethers.ZeroAddress], await safe.nonce());
            await expect(execute(tx, user1)).to.be.revertedWith("missing co-signature");
            await expect(execute(tx, user1, await coSign(pq1, tx))).to.emit(safe, "ChangedGuard");
        });
    });

    describe("messages", () => {
        const hash = hre.ethers.id("a message");

        it("are not signed off-chain by the owners", async () => {
            const {
                safe,
                validator,
                users: [user1],
            } = await setupTests();
            const messageHash = calculateSafeMessageHash(await safe.getAddress(), hash, await chainId());
            const signatures = buildSignatureBytes([await signHash(user1, messageHash)]);
            await expect(validator.isValidSignature(hash, signatures)).to.be.revertedWith("Signature not supported");
        });

        it("are signed with a co-signed SignMessageLib transaction", async () => {
            const {
                safe,
                validator,
                signMessageLib,
                users: [user1],
                pq1,
                coSign,
                execute,
            } = await setupTests();
            await expect(validator.isValidSignature(hash, "0x")).to.be.revertedWith("Hash not approved");

            const tx = await buildContractCall(signMessageLib, "signMessage", [hash], await safe.nonce(), true);
            await expect(execute(tx, user1)).to.be.revertedWith("missing co-signature");
            await expect(execute(tx, user1, await coSign(pq1, tx))).to.emit(safe, "ExecutionSuccess");

            expect(await validator.isValidSignature(hash, "0x")).to.eq("0x1626ba7e");
        });
    });
});
