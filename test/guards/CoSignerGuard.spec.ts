import { expect } from "chai";
import hre from "hardhat";
import { getCompatFallbackHandler, getMock, getMultiSendCallOnly, getSafe } from "../utils/setup";
import {
    buildContractCall,
    buildSafeTransaction,
    buildSignatureBytes,
    calculateSafeTransactionHash,
    EIP712_SAFE_MESSAGE_TYPE,
    executeTxWithSigners,
    safeSignTypedData,
} from "../../src/utils/execution";
import { buildMultiSendSafeTx } from "../../src/utils/multisend";

describe("CoSignerGuard", () => {
    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        const signers = await hre.ethers.getSigners();
        const [user1, user2] = signers;
        const guardFactory = await hre.ethers.getContractFactory("CoSignerGuard");
        const guard = await guardFactory.deploy();
        const guardAddress = await guard.getAddress();
        const mock = await getMock();

        // The co-signer is a Safe owned by `user2`, answering EIP-1271 through its fallback handler.
        const handler = await getCompatFallbackHandler();
        const coSigner = await getSafe({ owners: [user2.address], fallbackHandler: await handler.getAddress() });

        // Enable the guard and set the co-signer in a single transaction.
        const safe = await getSafe({ owners: [user1.address] });
        const multiSend = await getMultiSendCallOnly();
        const configure = await buildMultiSendSafeTx(
            multiSend,
            [
                await buildContractCall(safe, "setGuard", [guardAddress], 0),
                await buildContractCall(guard, "setCoSigner", [await coSigner.getAddress()], 0),
            ],
            await safe.nonce(),
        );
        await executeTxWithSigners(safe, configure, [user1]);

        return {
            safe,
            coSigner,
            mock,
            signers,
        };
    });

    describe("only co-signed transactions should be executed", () => {
        it("should allow a co-signed transaction", async () => {
            const {
                safe,
                coSigner,
                mock,
                signers: [user1, user2],
            } = await setupTests();
            const safeAddress = await safe.getAddress();
            const { chainId } = await hre.ethers.provider.getNetwork();
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), data: "0xbaddad42", nonce: await safe.nonce() });

            // The owners of the co-signer Safe sign the Safe transaction hash as a `SafeMessage`.
            const safeTxHash = calculateSafeTransactionHash(safeAddress, safeTx, chainId);
            const coSignature = buildSignatureBytes([
                {
                    signer: user2.address,
                    data: await user2.signTypedData({ verifyingContract: await coSigner.getAddress(), chainId }, EIP712_SAFE_MESSAGE_TYPE, {
                        message: safeTxHash,
                    }),
                },
            ]);
            // The co-signature is appended to the owner signatures, followed by its length and the co-signature type hash.
            const signatures = hre.ethers.concat([
                buildSignatureBytes([await safeSignTypedData(user1, safeAddress, safeTx)]),
                coSignature,
                hre.ethers.toBeHex(hre.ethers.dataLength(coSignature), 32),
                hre.ethers.id("CoSignerGuard.Signature.v1"),
            ]);

            await expect(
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
                ),
            ).to.emit(safe, "ExecutionSuccess");
        });

        it("should not allow a transaction without a co-signature", async () => {
            const {
                safe,
                mock,
                signers: [user1],
            } = await setupTests();
            const safeTx = buildSafeTransaction({ to: await mock.getAddress(), data: "0xbaddad42", nonce: await safe.nonce() });

            await expect(executeTxWithSigners(safe, safeTx, [user1])).to.be.revertedWith("missing co-signature");
        });
    });
});
