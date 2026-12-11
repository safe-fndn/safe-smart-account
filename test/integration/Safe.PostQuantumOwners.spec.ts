import { expect } from "chai";
import hre from "hardhat";
import { getCompatFallbackHandler, getLeanSphincsSignerFactory, getMock, getSafe } from "../utils/setup";
import { leanSphincsKey } from "../utils/leanSphincs";
import {
    buildContractSignature,
    buildSafeTransaction,
    buildSignatureBytes,
    calculateSafeMessageHash,
    calculateSafeTransactionHash,
    executeTx,
    SafeSignature,
    signHash,
} from "../../src/utils/execution";
import { chainId } from "../utils/encoding";

// An example of a post-quantum (PQ) ready Safe: two of its three owners are leanSPHINCS signers, and the third is an
// ECDSA key. With a threshold of two, every transaction and every message needs at least one leanSPHINCS signature,
// so an attacker that can forge ECDSA signatures cannot act for the Safe on their own. This also makes it safe to keep
// accepting off-chain owner signatures for EIP-1271 messages with the `CompatibilityFallbackHandler`.
describe("Safe with post-quantum owners", () => {
    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        const [user1] = await hre.ethers.getSigners();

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
                key,
                address,
                // A leanSPHINCS owner signs the hash followed by the message suffix, as a contract signature (`v = 0`).
                sign: async (hash: string) => buildContractSignature(address, await key.sign(hre.ethers.concat([hash, suffix]))),
            };
        };
        const pq1 = await pqOwner("PQ owner 1");
        const pq2 = await pqOwner("PQ owner 2");

        const handler = await getCompatFallbackHandler();
        const safe = await getSafe({
            owners: [pq1.address, pq2.address, user1.address],
            threshold: 2,
            fallbackHandler: await handler.getAddress(),
        });
        const safeAddress = await safe.getAddress();

        return {
            safe,
            // The Safe answers EIP-1271 through its fallback handler.
            validator: handler.attach(safeAddress) as typeof handler,
            mock: await getMock(),
            pq1,
            pq2,
            ecdsa: { sign: (hash: string) => signHash(user1, hash) },
        };
    });

    type Signer = { sign: (hash: string) => Promise<SafeSignature> };

    describe("transactions", () => {
        const execute = async (signers: Signer[]) => {
            const { safe, mock } = await setupTests();
            const safeAddress = await safe.getAddress();
            const tx = buildSafeTransaction({ to: await mock.getAddress(), data: "0xbaddad42", nonce: await safe.nonce() });
            const safeTxHash = calculateSafeTransactionHash(safeAddress, tx, await chainId());
            return { safe, tx: executeTx(safe, tx, await Promise.all(signers.map((signer) => signer.sign(safeTxHash)))) };
        };

        it("executes with two leanSPHINCS signatures", async () => {
            const { pq1, pq2 } = await setupTests();
            const { safe, tx } = await execute([pq1, pq2]);
            await expect(tx).to.emit(safe, "ExecutionSuccess");
        });

        it("executes with a leanSPHINCS and an ECDSA signature", async () => {
            const { pq2, ecdsa } = await setupTests();
            const { safe, tx } = await execute([pq2, ecdsa]);
            await expect(tx).to.emit(safe, "ExecutionSuccess");
        });

        it("does not execute with only an ECDSA signature", async () => {
            const { ecdsa } = await setupTests();
            const { tx } = await execute([ecdsa]);
            await expect(tx).to.be.revertedWith("GS020");
        });

        it("does not execute with a leanSPHINCS signature of another key", async () => {
            const { pq1, pq2, ecdsa } = await setupTests();
            const forged = { sign: async (hash: string) => ({ ...(await pq1.sign(hash)), signer: pq2.address }) };
            const { tx } = await execute([forged, ecdsa]);
            await expect(tx).to.be.revertedWith("GS024");
        });
    });

    describe("messages", () => {
        const hash = hre.ethers.id("a message");

        const signatures = async (signers: Signer[]) => {
            const { safe } = await setupTests();
            const messageHash = calculateSafeMessageHash(await safe.getAddress(), hash, await chainId());
            return buildSignatureBytes(await Promise.all(signers.map((signer) => signer.sign(messageHash))));
        };

        it("are signed off-chain by a leanSPHINCS and an ECDSA owner", async () => {
            const { validator, pq1, ecdsa } = await setupTests();
            expect(await validator.isValidSignature(hash, await signatures([pq1, ecdsa]))).to.eq("0x1626ba7e");
        });

        it("are signed off-chain by two leanSPHINCS owners", async () => {
            const { validator, pq1, pq2 } = await setupTests();
            expect(await validator.isValidSignature(hash, await signatures([pq1, pq2]))).to.eq("0x1626ba7e");
        });

        it("are not signed by only an ECDSA owner", async () => {
            const { validator, ecdsa } = await setupTests();
            await expect(validator.isValidSignature(hash, await signatures([ecdsa]))).to.be.revertedWith("GS020");
        });
    });
});
