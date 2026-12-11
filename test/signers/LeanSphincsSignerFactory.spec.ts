import { expect } from "chai";
import hre from "hardhat";
import { getLeanSphincs, getLeanSphincsSignerFactory } from "../utils/setup";
import { leanSphincsKey, LeanSphincsKey } from "../utils/leanSphincs";

describe("LeanSphincsSignerFactory", () => {
    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        return {
            verifier: await getLeanSphincs(),
            factory: await getLeanSphincsSignerFactory(),
            key: await leanSphincsKey(hre.ethers.id("LeanSphincsSignerFactory key")),
            otherKey: await leanSphincsKey(hre.ethers.id("LeanSphincsSignerFactory other key")),
        };
    });

    const pubkey = (key: LeanSphincsKey) => [hre.ethers.dataSlice(key.P, 0, 18), hre.ethers.dataSlice(key.root, 0, 18)] as const;

    it("has the deployed verifier", async () => {
        const { verifier, factory } = await setupTests();
        expect(await factory.VERIFIER()).to.eq(await verifier.getAddress());
    });

    describe("getSigner", () => {
        it("is the CREATE2 address of the signer", async () => {
            const { verifier, factory, key } = await setupTests();
            const LeanSphincsSigner = await hre.ethers.getContractFactory("LeanSphincsSigner");
            const { data } = await LeanSphincsSigner.getDeployTransaction(await verifier.getAddress(), ...pubkey(key));
            const expected = hre.ethers.getCreate2Address(await factory.getAddress(), hre.ethers.ZeroHash, hre.ethers.keccak256(data));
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
        it("creates the signer at its address", async () => {
            const { verifier, factory, key } = await setupTests();
            const address = await factory.getSigner(...pubkey(key));
            expect(await hre.ethers.provider.getCode(address)).to.eq("0x");

            expect(await factory.createSigner.staticCall(...pubkey(key))).to.eq(address);
            await expect(factory.createSigner(...pubkey(key)))
                .to.emit(factory, "SignerCreated")
                .withArgs(address, ...pubkey(key));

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
