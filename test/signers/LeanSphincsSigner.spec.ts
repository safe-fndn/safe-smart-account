import { expect } from "chai";
import hre from "hardhat";
import { getAbi, getLeanSphincs, getLeanSphincsSigner, getLeanSphincsSignerFactory, getSafe } from "../utils/setup";
import { leanSphincsKey, LeanSphincsKey } from "../utils/leanSphincs";
import { buildContractSignature, buildSafeTransaction, calculateSafeTransactionHash, executeTx, signHash } from "../../src/utils/execution";
import { Safe } from "../../typechain-types";
import { chainId } from "../utils/encoding";
import deploymentData from "../json/safeDeployment.json";

describe("LeanSphincsSigner", () => {
    const EIP1271_MAGIC_VALUE = "0x1626ba7e";
    const LEGACY_EIP1271_MAGIC_VALUE = "0x20c13b0b";
    const MESSAGE_SUFFIX = "0x0000000000000000";

    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        const verifier = await getLeanSphincs();
        const singleton = await getLeanSphincsSigner();
        const factory = await getLeanSphincsSignerFactory();
        const key = await leanSphincsKey(hre.ethers.id("LeanSphincsSigner key"));
        const otherKey = await leanSphincsKey(hre.ethers.id("LeanSphincsSigner other key"));
        await factory.createSigner(key.pubkeySeed, key.pubkeyRoot);
        const signer = await hre.ethers.getContractAt("LeanSphincsSigner", await factory.getSigner(key.pubkeySeed, key.pubkeyRoot));
        return {
            verifier,
            singleton,
            key,
            otherKey,
            signer,
            signers: await hre.ethers.getSigners(),
        };
    });

    const leanSphincsSign = (key: LeanSphincsKey, hash: string, suffix = MESSAGE_SUFFIX) => key.sign(hre.ethers.concat([hash, suffix]));

    it("has the verifier, the public key and the message suffix", async () => {
        const { verifier, key, signer } = await setupTests();
        expect(await signer.VERIFIER()).to.eq(await verifier.getAddress());
        expect(await signer.PUBKEY_SEED()).to.eq(key.pubkeySeed);
        expect(await signer.PUBKEY_ROOT()).to.eq(key.pubkeyRoot);
        expect(await signer.MESSAGE_SUFFIX()).to.eq(MESSAGE_SUFFIX);
    });

    it("rejects ETH transfers", async () => {
        const {
            signer,
            signers: [user1],
        } = await setupTests();
        await expect(user1.sendTransaction({ to: await signer.getAddress(), value: 1 })).to.be.reverted;
    });

    it("reverts when public-key methods are called directly on the singleton", async () => {
        const { verifier, singleton } = await setupTests();
        expect(await singleton.VERIFIER()).to.eq(await verifier.getAddress());
        expect(await singleton.MESSAGE_SUFFIX()).to.eq(MESSAGE_SUFFIX);
        await expect(singleton.PUBKEY_SEED()).to.be.revertedWith("Invalid signer proxy");
        await expect(singleton.PUBKEY_ROOT()).to.be.revertedWith("Invalid signer proxy");
        await expect(singleton["isValidSignature(bytes32,bytes)"](hre.ethers.ZeroHash, "0x")).to.be.revertedWith("Invalid signer proxy");
        await expect(singleton["isValidSignature(bytes,bytes)"]("0x", "0x")).to.be.revertedWith("Invalid signer proxy");
    });

    describe("isValidSignature(bytes32,bytes)", () => {
        const hash = hre.ethers.id("a message");

        it("accepts a signature of the hash", async () => {
            const { key, signer } = await setupTests();
            const signature = await leanSphincsSign(key, hash);
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, signature)).to.eq(EIP1271_MAGIC_VALUE);
        });

        it("rejects a signature of another hash", async () => {
            const { key, signer } = await setupTests();
            const signature = await leanSphincsSign(key, hre.ethers.id("another message"));
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, signature)).to.eq("0x00000000");
        });

        it("rejects a signature of the hash with another suffix", async () => {
            const { key, signer } = await setupTests();
            const signature = await leanSphincsSign(key, hash, "0x0000000000000001");
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, signature)).to.eq("0x00000000");
        });

        it("rejects a signature of another key", async () => {
            const { otherKey, signer } = await setupTests();
            const signature = await leanSphincsSign(otherKey, hash);
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, signature)).to.eq("0x00000000");
        });

        it("rejects a signature of another length", async () => {
            const { key, signer } = await setupTests();
            const signature = await leanSphincsSign(key, hash);
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, hre.ethers.dataSlice(signature, 1))).to.eq("0x00000000");
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, hre.ethers.concat([signature, "0x00"]))).to.eq("0x00000000");
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, "0x")).to.eq("0x00000000");
        });

        it("accepts a signature in calldata that is not canonically encoded", async () => {
            // The verifier only accepts the canonical ABI encoding of its arguments, so the signer must encode the
            // call to the verifier itself, and not depend on the encoding of its own calldata.
            const { key, signer } = await setupTests();
            const signature = await leanSphincsSign(key, hash);
            const data = signer.interface.encodeFunctionData("isValidSignature(bytes32,bytes)", [hash, signature]);
            const padding = 32 - (hre.ethers.dataLength(signature) % 32);
            const dirtyData = hre.ethers.concat([
                hre.ethers.dataSlice(data, 0, hre.ethers.dataLength(data) - padding),
                new Uint8Array(padding).fill(0xff),
                "0xdeadbeef",
            ]);
            const result = await hre.ethers.provider.call({ to: await signer.getAddress(), data: dirtyData });
            expect(signer.interface.decodeFunctionResult("isValidSignature(bytes32,bytes)", result)[0]).to.eq(EIP1271_MAGIC_VALUE);
        });
    });

    describe("isValidSignature(bytes,bytes)", () => {
        const data = hre.ethers.toUtf8Bytes("a message");

        it("accepts a signature of the hash of the data", async () => {
            const { key, signer } = await setupTests();
            const signature = await leanSphincsSign(key, hre.ethers.keccak256(data));
            expect(await signer["isValidSignature(bytes,bytes)"](data, signature)).to.eq(LEGACY_EIP1271_MAGIC_VALUE);
        });

        it("rejects a signature of the hash of other data", async () => {
            const { key, signer } = await setupTests();
            const signature = await leanSphincsSign(key, hre.ethers.id("another message"));
            expect(await signer["isValidSignature(bytes,bytes)"](data, signature)).to.eq("0x00000000");
        });

        it("rejects a signature of another key", async () => {
            const { otherKey, signer } = await setupTests();
            const signature = await leanSphincsSign(otherKey, hre.ethers.keccak256(data));
            expect(await signer["isValidSignature(bytes,bytes)"](data, signature)).to.eq("0x00000000");
        });
    });

    describe("as a Safe owner", () => {
        const executeWithSigner = async (safeAddress: string, key: LeanSphincsKey, signerAddress: string) => {
            const safe = await hre.ethers.getContractAt("Safe", safeAddress);
            const tx = buildSafeTransaction({ to: safeAddress, nonce: await safe.nonce() });
            const signature = await leanSphincsSign(key, calculateSafeTransactionHash(safeAddress, tx, await chainId()));
            return executeTx(safe, tx, [buildContractSignature(signerAddress, signature)]);
        };

        it("signs transactions", async () => {
            const { key, signer } = await setupTests();
            const signerAddress = await signer.getAddress();
            const safe = await getSafe({ owners: [signerAddress] });
            const safeAddress = await safe.getAddress();
            await expect(executeWithSigner(safeAddress, key, signerAddress)).to.emit(safe, "ExecutionSuccess");
            expect(await safe.nonce()).to.eq(1n);
        });

        it("signs transactions together with other owners", async () => {
            const {
                key,
                signer,
                signers: [user1],
            } = await setupTests();
            const signerAddress = await signer.getAddress();
            const safe = await getSafe({ owners: [signerAddress, user1.address] });
            const safeAddress = await safe.getAddress();
            const tx = buildSafeTransaction({ to: safeAddress, nonce: await safe.nonce() });
            const safeTxHash = calculateSafeTransactionHash(safeAddress, tx, await chainId());
            const signatures = [
                buildContractSignature(signerAddress, await leanSphincsSign(key, safeTxHash)),
                await signHash(user1, safeTxHash),
            ];
            await expect(executeTx(safe, tx, signatures)).to.emit(safe, "ExecutionSuccess");
        });

        it("does not sign transactions with another key's signature", async () => {
            const { otherKey, signer } = await setupTests();
            const signerAddress = await signer.getAddress();
            const safe = await getSafe({ owners: [signerAddress] });
            await expect(executeWithSigner(await safe.getAddress(), otherKey, signerAddress)).to.be.revertedWith("GS024");
        });

        for (const [version, bytecode] of [
            ["1.4.1", deploymentData.safe141],
            ["1.3.0", deploymentData.safe130],
        ]) {
            it(`signs transactions of a Safe ${version}`, async () => {
                const {
                    key,
                    signer,
                    signers: [user1],
                } = await setupTests();
                const singleton = await new hre.ethers.ContractFactory(await getAbi("Safe"), bytecode, user1).deploy();
                const signerAddress = await signer.getAddress();
                const safe = await getSafe({ singleton: singleton as unknown as Safe, owners: [signerAddress] });
                expect(await safe.VERSION()).to.eq(version);
                await expect(executeWithSigner(await safe.getAddress(), key, signerAddress)).to.emit(safe, "ExecutionSuccess");
            });
        }
    });
});
