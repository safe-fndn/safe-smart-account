import { expect } from "chai";
import hre from "hardhat";
import { AddressZero } from "@ethersproject/constants";
import { Signer } from "ethers";
import {
    getCompatFallbackHandler,
    getMock,
    getMultiSendCallOnly,
    getSafe,
    getSafeSingleton,
    getSafeTemplate,
    getSignMessageLib,
} from "../utils/setup";
import {
    buildContractCall,
    buildSafeTransaction,
    buildSignatureBytes,
    calculateSafeTransactionHash,
    executeContractCallWithSigners,
    EIP712_SAFE_MESSAGE_TYPE,
    executeTxWithSigners,
    safeSignTypedData,
    SafeTransaction,
} from "../../src/utils/execution";
import { buildMultiSendSafeTx } from "../../src/utils/multisend";
import { Safe } from "../../typechain-types";

const EIP1271_MAGIC_VALUE = "0x1626ba7e";

describe("CoSignerGuard", () => {
    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        const signers = await hre.ethers.getSigners();
        const [user1, user2] = signers;
        const handler = await getCompatFallbackHandler();
        const handlerAddress = await handler.getAddress();

        const guardDeployment = await deployments.get("CoSignerGuard");
        const guard = await hre.ethers.getContractAt("CoSignerGuard", guardDeployment.address);
        const guardAddress = await guard.getAddress();

        // The co-signer is a Safe owned by `user2`, answering EIP-1271 through its fallback handler.
        const coSigner = await getSafe({ owners: [user2.address], fallbackHandler: handlerAddress });
        const coSignerAddress = await coSigner.getAddress();

        // The guarded Safe owned by `user1`, configured with the guard and the co-signer in a single transaction.
        const safe = await getSafe({ owners: [user1.address] });
        const multiSend = await getMultiSendCallOnly();
        const configure = await buildMultiSendSafeTx(
            multiSend,
            [
                await buildContractCall(safe, "setGuard", [guardAddress], 0),
                await buildContractCall(guard, "setCoSigner", [coSignerAddress], 0),
            ],
            await safe.nonce(),
        );
        await executeTxWithSigners(safe, configure, [user1]);

        const mock = await getMock();

        return { safe, guard, coSigner, mock, signers };
    });

    const safeTxHash = async (safe: Safe, safeTx: SafeTransaction) => {
        const { chainId } = await hre.ethers.provider.getNetwork();
        return calculateSafeTransactionHash(await safe.getAddress(), safeTx, chainId);
    };

    // Signs a Safe transaction hash as a co-signer Safe: its owners sign the `SafeMessage` of the hash, which is what
    // the `CompatibilityFallbackHandler` checks.
    const coSign = async (coSigner: Safe, hash: string, owners: Signer[]) => {
        const { chainId } = await hre.ethers.provider.getNetwork();
        const domain = { verifyingContract: await coSigner.getAddress(), chainId };
        const signatures = await Promise.all(
            owners.map(async (owner) => ({
                signer: await owner.getAddress(),
                data: await owner.signTypedData(domain, EIP712_SAFE_MESSAGE_TYPE, { message: hash }),
            })),
        );
        return buildSignatureBytes(signatures);
    };

    // Encodes signatures in the `{owner signatures}{co-signature}{uint256 co-signature length}` format.
    const withCoSignature = (ownerSignatures: string, coSignature: string) => {
        const length = hre.ethers.dataLength(coSignature);
        return hre.ethers.concat([ownerSignatures, coSignature, hre.ethers.toBeHex(length, 32)]);
    };

    const execTransaction = async (safe: Safe, safeTx: SafeTransaction, signatures: string) =>
        safe.execTransaction(
            safeTx.to,
            safeTx.value,
            safeTx.data,
            safeTx.operation,
            safeTx.safeTxGas,
            safeTx.baseGas,
            safeTx.gasPrice,
            safeTx.gasToken,
            safeTx.refundReceiver,
            signatures,
        );

    const execCoSigned = async (safe: Safe, safeTx: SafeTransaction, owners: Signer[], coSigner: Safe, coSignerOwners: Signer[]) => {
        const safeAddress = await safe.getAddress();
        const ownerSignatures = buildSignatureBytes(
            await Promise.all(owners.map((owner) => safeSignTypedData(owner, safeAddress, safeTx))),
        );
        const coSignature = await coSign(coSigner, await safeTxHash(safe, safeTx), coSignerOwners);
        return execTransaction(safe, safeTx, withCoSignature(ownerSignatures, coSignature));
    };

    describe("supportsInterface", () => {
        it("supports the transaction guard and ERC-165 interfaces", async () => {
            const { guard } = await setupTests();

            expect(await guard.supportsInterface("0xe6d7a83a")).to.be.true;
            expect(await guard.supportsInterface("0x01ffc9a7")).to.be.true;
            expect(await guard.supportsInterface("0x58401ed8")).to.be.false;
        });
    });

    describe("setCoSigner", () => {
        it("sets the co-signer of the calling Safe", async () => {
            const { safe, guard, coSigner } = await setupTests();

            expect(await guard.coSigners(await safe.getAddress())).to.equal(await coSigner.getAddress());
        });

        it("emits an event", async () => {
            const {
                guard,
                signers: [user1, , user3],
            } = await setupTests();

            await expect(guard.connect(user1).setCoSigner(user3.address))
                .to.emit(guard, "ChangedCoSigner")
                .withArgs(user1.address, user3.address);
            expect(await guard.coSigners(user1.address)).to.equal(user3.address);
        });

        it("requires a co-signature to unset the co-signer", async () => {
            const {
                safe,
                guard,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            const safeTx = await buildContractCall(guard, "setCoSigner", [AddressZero], await safe.nonce());

            await expect(executeTxWithSigners(safe, safeTx, [user1])).to.be.revertedWith("invalid co-signature length");
            await expect(execCoSigned(safe, safeTx, [user1], coSigner, [user2]))
                .to.emit(guard, "ChangedCoSigner")
                .withArgs(await safe.getAddress(), AddressZero);

            const unguardedTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            await expect(executeTxWithSigners(safe, unguardedTx, [user1])).to.emit(safe, "ExecutionSuccess");
        });

        it("requires a co-signature to change the co-signer", async () => {
            const {
                safe,
                guard,
                coSigner,
                signers: [user1, user2, user3],
            } = await setupTests();
            const safeTx = await buildContractCall(guard, "setCoSigner", [user3.address], await safe.nonce());

            await expect(executeTxWithSigners(safe, safeTx, [user1])).to.be.revertedWith("invalid co-signature length");
            await expect(execCoSigned(safe, safeTx, [user1], coSigner, [user2]))
                .to.emit(guard, "ChangedCoSigner")
                .withArgs(await safe.getAddress(), user3.address);
        });

        it("requires a co-signature to remove the guard", async () => {
            const {
                safe,
                coSigner,
                signers: [user1, user2],
            } = await setupTests();
            const safeTx = await buildContractCall(safe, "setGuard", [AddressZero], await safe.nonce());

            await expect(executeTxWithSigners(safe, safeTx, [user1])).to.be.revertedWith("invalid co-signature length");
            await execCoSigned(safe, safeTx, [user1], coSigner, [user2]);
            await executeContractCallWithSigners(safe, safe, "setGuard", [AddressZero], [user1]);
        });
    });

    describe("checkTransaction", () => {
        it("allows co-signed transactions", async () => {
            const {
                safe,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), data: "0xbaddad42", nonce: await safe.nonce() });

            await expect(execCoSigned(safe, safeTx, [user1], coSigner, [user2])).to.emit(safe, "ExecutionSuccess");
            expect(await mock.invocationCount()).to.equal(1);
        });

        it("allows co-signatures pre-approved by the co-signer", async () => {
            const {
                safe,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), data: "0xbaddad42", nonce: await safe.nonce() });
            const signMessageLib = await getSignMessageLib();
            await executeContractCallWithSigners(coSigner, signMessageLib, "signMessage", [await safeTxHash(safe, safeTx)], [user2], true);

            const ownerSignatures = buildSignatureBytes([await safeSignTypedData(user1, await safe.getAddress(), safeTx)]);
            await expect(execTransaction(safe, safeTx, withCoSignature(ownerSignatures, "0x"))).to.emit(safe, "ExecutionSuccess");
        });

        it("reverts without a co-signature", async () => {
            const {
                safe,
                mock,
                signers: [user1],
            } = await setupTests();
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            const ownerSignatures = buildSignatureBytes([await safeSignTypedData(user1, await safe.getAddress(), safeTx)]);

            await expect(execTransaction(safe, safeTx, ownerSignatures)).to.be.revertedWith("invalid co-signature length");
            await expect(execTransaction(safe, safeTx, withCoSignature(ownerSignatures, "0x"))).to.be.revertedWith("invalid co-signature");
        });

        it("reverts for a co-signature of another transaction", async () => {
            const {
                safe,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            const nonce = await safe.nonce();
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce });
            const otherSafeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: nonce + 1n });
            const ownerSignatures = buildSignatureBytes([await safeSignTypedData(user1, await safe.getAddress(), safeTx)]);
            const coSignature = await coSign(coSigner, await safeTxHash(safe, otherSafeTx), [user2]);

            await expect(execTransaction(safe, safeTx, withCoSignature(ownerSignatures, coSignature))).to.be.revertedWith(
                "invalid co-signature",
            );
        });

        it("reverts for a co-signature from someone other than the co-signer's owners", async () => {
            const {
                safe,
                coSigner,
                mock,
                signers: [user1, , user3],
            } = await setupTests();
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });

            await expect(execCoSigned(safe, safeTx, [user1], coSigner, [user3])).to.be.revertedWith("invalid co-signature");
        });

        it("reverts for a co-signature length that is out of bounds", async () => {
            const {
                safe,
                mock,
                signers: [user1],
            } = await setupTests();
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            const ownerSignatures = buildSignatureBytes([await safeSignTypedData(user1, await safe.getAddress(), safeTx)]);
            const length = hre.ethers.dataLength(ownerSignatures) + 1;

            await expect(
                execTransaction(safe, safeTx, hre.ethers.concat([ownerSignatures, hre.ethers.toBeHex(length, 32)])),
            ).to.be.revertedWith("invalid co-signature length");
        });

        it("allows transactions without a co-signature for a Safe without a co-signer", async () => {
            const {
                guard,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            const safe = await getSafe({ owners: [user1.address] });
            await executeContractCallWithSigners(safe, safe, "setGuard", [await guard.getAddress()], [user1]);
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            await expect(executeTxWithSigners(safe, safeTx, [user1])).to.emit(safe, "ExecutionSuccess");

            // The co-signer can be set in a separate transaction, after which co-signatures are required.
            await executeContractCallWithSigners(safe, guard, "setCoSigner", [await coSigner.getAddress()], [user1]);
            const coSignedTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            await expect(executeTxWithSigners(safe, coSignedTx, [user1])).to.be.revertedWith("invalid co-signature length");
            await expect(execCoSigned(safe, coSignedTx, [user1], coSigner, [user2])).to.emit(safe, "ExecutionSuccess");
        });

        it("checks the co-signature against the hash signed with the previous nonce", async () => {
            const {
                safe,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            const nonce = await safe.nonce();
            for (const n of [nonce, nonce + 1n, nonce + 2n]) {
                const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: n });
                await execCoSigned(safe, safeTx, [user1], coSigner, [user2]);
            }
            expect(await safe.nonce()).to.equal(nonce + 3n);
        });

        it("works with owner contract signatures", async () => {
            const {
                guard,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            // An owner Safe that signs with a contract signature, whose dynamic part precedes the co-signature.
            const handler = await getCompatFallbackHandler();
            const ownerSafe = await getSafe({ owners: [user1.address], fallbackHandler: await handler.getAddress() });
            const safe = await getSafe({ owners: [await ownerSafe.getAddress()] });
            const multiSend = await getMultiSendCallOnly();
            const configure = await buildMultiSendSafeTx(
                multiSend,
                [
                    await buildContractCall(safe, "setGuard", [await guard.getAddress()], 0),
                    await buildContractCall(guard, "setCoSigner", [await coSigner.getAddress()], 0),
                ],
                await safe.nonce(),
            );
            const sign = async (safeTx: SafeTransaction) =>
                buildSignatureBytes([
                    {
                        signer: await ownerSafe.getAddress(),
                        data: await coSign(ownerSafe, await safeTxHash(safe, safeTx), [user1]),
                        dynamic: true,
                    },
                ]);
            await execTransaction(safe, configure, await sign(configure));

            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            const coSignature = await coSign(coSigner, await safeTxHash(safe, safeTx), [user2]);
            await expect(execTransaction(safe, safeTx, withCoSignature(await sign(safeTx), coSignature))).to.emit(safe, "ExecutionSuccess");
        });
    });

    describe("strict EIP-1271", () => {
        const setupMockCoSigner = async () => {
            const { safe, coSigner, guard, mock, signers } = await setupTests();
            const [user1, user2] = signers;
            const mockCoSigner = await getMock();
            const safeTx = await buildContractCall(guard, "setCoSigner", [await mockCoSigner.getAddress()], await safe.nonce());
            await execCoSigned(safe, safeTx, [user1], coSigner, [user2]);

            const exec = async () => {
                const tx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
                const ownerSignatures = buildSignatureBytes([await safeSignTypedData(user1, await safe.getAddress(), tx)]);
                return execTransaction(safe, tx, withCoSignature(ownerSignatures, "0xc051"));
            };
            return { safe, mockCoSigner, exec };
        };

        it("accepts exactly the ABI-encoded magic value", async () => {
            const { safe, mockCoSigner, exec } = await setupMockCoSigner();
            await mockCoSigner.givenAnyReturn(hre.ethers.zeroPadBytes(EIP1271_MAGIC_VALUE, 32));

            await expect(exec()).to.emit(safe, "ExecutionSuccess");
        });

        it("passes the Safe transaction hash and the co-signature to the co-signer", async () => {
            const { safe, coSigner, guard, mock, signers } = await setupTests();
            const [user1, user2] = signers;
            const mockCoSigner = await getMock();
            await execCoSigned(
                safe,
                await buildContractCall(guard, "setCoSigner", [await mockCoSigner.getAddress()], await safe.nonce()),
                [user1],
                coSigner,
                [user2],
            );
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            const validator = await hre.ethers.getContractAt("ISignatureValidator", await mockCoSigner.getAddress());
            const calldata = validator.interface.encodeFunctionData("isValidSignature", [await safeTxHash(safe, safeTx), "0xc051"]);
            await mockCoSigner.givenCalldataReturn(calldata, hre.ethers.zeroPadBytes(EIP1271_MAGIC_VALUE, 32));

            const ownerSignatures = buildSignatureBytes([await safeSignTypedData(user1, await safe.getAddress(), safeTx)]);
            await expect(execTransaction(safe, safeTx, withCoSignature(ownerSignatures, "0xc051"))).to.emit(safe, "ExecutionSuccess");
        });

        for (const [description, returnData] of [
            ["a different value", hre.ethers.zeroPadBytes("0x20c13b0b", 32)],
            ["the magic value with dirty lower bits", hre.ethers.concat([EIP1271_MAGIC_VALUE, hre.ethers.toBeHex(1, 28)])],
            [
                "the magic value with trailing data",
                hre.ethers.concat([hre.ethers.zeroPadBytes(EIP1271_MAGIC_VALUE, 32), hre.ethers.ZeroHash]),
            ],
            ["the unpadded magic value", EIP1271_MAGIC_VALUE],
            ["no data", "0x"],
        ]) {
            it(`rejects ${description}`, async () => {
                const { mockCoSigner, exec } = await setupMockCoSigner();
                await mockCoSigner.givenAnyReturn(returnData);

                await expect(exec()).to.be.revertedWith("invalid co-signature");
            });
        }

        it("rejects a reverting co-signer", async () => {
            const { mockCoSigner, exec } = await setupMockCoSigner();
            await mockCoSigner.givenAnyRevert();

            await expect(exec()).to.be.revertedWith("invalid co-signature");
        });

        it("rejects a co-signer without code", async () => {
            const { safe, coSigner, guard, mock, signers } = await setupTests();
            const [user1, user2, user3] = signers;
            await execCoSigned(
                safe,
                await buildContractCall(guard, "setCoSigner", [user3.address], await safe.nonce()),
                [user1],
                coSigner,
                [user2],
            );
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            const ownerSignatures = buildSignatureBytes([await safeSignTypedData(user1, await safe.getAddress(), safeTx)]);

            await expect(execTransaction(safe, safeTx, withCoSignature(ownerSignatures, "0x"))).to.be.revertedWith("invalid co-signature");
        });
    });

    describe("setup", () => {
        it("can be installed when setting up a Safe", async () => {
            const {
                guard,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            const template = await getSafeTemplate();
            const multiSend = await getMultiSendCallOnly();
            const configure = await buildMultiSendSafeTx(
                multiSend,
                [
                    await buildContractCall(template, "setGuard", [await guard.getAddress()], 0),
                    await buildContractCall(guard, "setCoSigner", [await coSigner.getAddress()], 0),
                ],
                0,
            );
            await template.setup([user1.address], 1, configure.to, configure.data, AddressZero, AddressZero, 0, AddressZero);
            const safe = (await getSafeSingleton()).attach(await template.getAddress()) as Safe;

            expect(await guard.coSigners(await safe.getAddress())).to.equal(await coSigner.getAddress());
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), nonce: await safe.nonce() });
            await expect(executeTxWithSigners(safe, safeTx, [user1])).to.be.revertedWith("invalid co-signature length");
            await expect(execCoSigned(safe, safeTx, [user1], coSigner, [user2])).to.emit(safe, "ExecutionSuccess");
        });
    });
});
