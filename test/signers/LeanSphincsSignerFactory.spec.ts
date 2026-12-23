import { expect } from "chai";
import hre from "hardhat";
import { getLeanSphincs, getLeanSphincsSigner, getLeanSphincsSignerFactory } from "../utils/setup";
import { leanSphincsKey, LeanSphincsKey } from "../utils/leanSphincs";

describe("LeanSphincsSignerFactory", () => {
    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        return {
            verifier: await getLeanSphincs(),
            singleton: await getLeanSphincsSigner(),
            factory: await getLeanSphincsSignerFactory(),
            key: await leanSphincsKey(hre.ethers.id("LeanSphincsSignerFactory key")),
            otherKey: await leanSphincsKey(hre.ethers.id("LeanSphincsSignerFactory other key")),
        };
    });

    const pubkey = (key: LeanSphincsKey) => [key.pubkeySeed, key.pubkeyRoot] as const;

    it("has the deployed singleton and verifier", async () => {
        const { verifier, singleton, factory } = await setupTests();
        expect(await factory.SINGLETON()).to.eq(await singleton.getAddress());
        expect(await factory.VERIFIER()).to.eq(await verifier.getAddress());
    });

    it("reverts if deployed with a singleton without code", async () => {
        const Factory = await hre.ethers.getContractFactory("LeanSphincsSignerFactory");
        await expect(Factory.deploy(hre.ethers.ZeroAddress)).to.be.revertedWith("Singleton contract not deployed");
    });

    describe("getSigner", () => {
        it("is the CREATE2 address of the minimal proxy signer", async () => {
            const { singleton, factory, key } = await setupTests();
            const initCode = hre.ethers.concat([
                "0x60558060093d393df3363d3d373d3d3d363d73",
                await singleton.getAddress(),
                "0x5af43d82803e903d91602b57fd5bf3",
                ...pubkey(key),
            ]);
            expect(hre.ethers.dataLength(initCode)).to.eq(94);
            expect(await factory.signerCreationCode(...pubkey(key))).to.eq(initCode);
            const expected = hre.ethers.getCreate2Address(await factory.getAddress(), hre.ethers.ZeroHash, hre.ethers.keccak256(initCode));
            expect(await factory.getSigner(...pubkey(key))).to.eq(expected);
        });

        it("is different for different keys", async () => {
            const { factory, key, otherKey } = await setupTests();
            const [pubkeySeed, pubkeyRoot] = pubkey(key);
            const [otherPubkeySeed, otherPubkeyRoot] = pubkey(otherKey);
            const signer = await factory.getSigner(pubkeySeed, pubkeyRoot);
            expect(await factory.getSigner(otherPubkeySeed, otherPubkeyRoot)).to.not.eq(signer);
            expect(await factory.getSigner(otherPubkeySeed, pubkeyRoot)).to.not.eq(signer);
            expect(await factory.getSigner(pubkeySeed, otherPubkeyRoot)).to.not.eq(signer);
        });
    });

    describe("createSigner", () => {
        it("creates an 85-byte minimal proxy signer at its address", async () => {
            const { verifier, singleton, factory, key } = await setupTests();
            const address = await factory.getSigner(...pubkey(key));
            expect(await hre.ethers.provider.getCode(address)).to.eq("0x");

            expect(await factory.createSigner.staticCall(...pubkey(key))).to.eq(address);
            await expect(factory.createSigner(...pubkey(key)))
                .to.emit(factory, "SignerCreated")
                .withArgs(address, ...pubkey(key));

            const runtimeCode = await hre.ethers.provider.getCode(address);
            const expectedRuntime = hre.ethers.concat([
                "0x363d3d373d3d3d363d73",
                await singleton.getAddress(),
                "0x5af43d82803e903d91602b57fd5bf3",
                ...pubkey(key),
            ]);
            expect(hre.ethers.dataLength(runtimeCode)).to.eq(85);
            expect(runtimeCode).to.eq(expectedRuntime);

            const signer = await hre.ethers.getContractAt("LeanSphincsSigner", address);
            expect(await signer.VERIFIER()).to.eq(await verifier.getAddress());
            expect(await signer.PUBKEY_SEED()).to.eq(pubkey(key)[0]);
            expect(await signer.PUBKEY_ROOT()).to.eq(pubkey(key)[1]);
        });

        it("returns the existing signer", async () => {
            const { factory, key } = await setupTests();
            const address = await factory.getSigner(...pubkey(key));
            await factory.createSigner(...pubkey(key));

            expect(await factory.createSigner.staticCall(...pubkey(key))).to.eq(address);
            await expect(factory.createSigner(...pubkey(key))).to.not.emit(factory, "SignerCreated");
        });

        it("creates a signer that verifies signatures of the key", async () => {
            const { factory, key, otherKey } = await setupTests();
            await factory.createSigner(...pubkey(key));
            const signer = await hre.ethers.getContractAt("LeanSphincsSigner", await factory.getSigner(...pubkey(key)));
            const hash = hre.ethers.id("a message");
            const message = hre.ethers.concat([hash, await signer.MESSAGE_SUFFIX()]);
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, await key.sign(message))).to.eq("0x1626ba7e");
            expect(await signer["isValidSignature(bytes32,bytes)"](hash, await otherKey.sign(message))).to.eq("0x00000000");
        });
    });
});
