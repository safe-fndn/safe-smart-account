import { expect } from "chai";
import hre from "hardhat";
import { getLeanSphincs } from "../utils/setup";
import vectors from "../json/leanSphincsVectors.json";
import { leanSphincsKey } from "../utils/leanSphincs";

// The `keccak256` of the init code built from <https://github.com/ethereum/lean-sphincs> at `dbf0510` (`forge build`
// in `evm`), so that `CREATE2` deployments of the official build and of this repository have the same address.
const OFFICIAL_INIT_CODE_HASH = "0x44c752c467b1a84552799ee72be9ddc96fe7863064362ee5c1e10bf84f070a25";

describe("LeanSphincs", () => {
    const setupTests = hre.deployments.createFixture(async ({ deployments }) => {
        await deployments.fixture();
        return {
            verifier: await getLeanSphincs(),
        };
    });

    const flipBit = (data: string, bit: number) => {
        const bytes = hre.ethers.getBytes(data);
        bytes[bit >> 3] ^= 1 << (bit & 7);
        return hre.ethers.hexlify(bytes);
    };

    it("is built to the same init code as the official repository", async () => {
        const artifact = await hre.artifacts.readArtifact("LeanSphincs");
        expect(hre.ethers.keccak256(artifact.bytecode)).to.eq(OFFICIAL_INIT_CODE_HASH);
    });

    for (const { label, P, root, m0, m1, signature } of vectors) {
        describe(label, () => {
            it("accepts the signature", async () => {
                const { verifier } = await setupTests();
                expect(await verifier.verify(P, root, m0, m1, signature)).to.be.true;
            });

            it("rejects another message", async () => {
                const { verifier } = await setupTests();
                expect(await verifier.verify(P, root, flipBit(m0, 0), m1, signature)).to.be.false;
                expect(await verifier.verify(P, root, m0, flipBit(m1, 0), signature)).to.be.false;
            });

            it("rejects another key", async () => {
                const { verifier } = await setupTests();
                expect(await verifier.verify(flipBit(P, 0), root, m0, m1, signature)).to.be.false;
                expect(await verifier.verify(P, flipBit(root, 0), m0, m1, signature)).to.be.false;
            });

            it("rejects a tampered signature", async () => {
                const { verifier } = await setupTests();
                const length = hre.ethers.dataLength(signature);
                for (const offset of [0, length >> 1, length - 1]) {
                    expect(await verifier.verify(P, root, m0, m1, flipBit(signature, offset * 8))).to.be.false;
                }
            });

            it("rejects a signature of another length", async () => {
                const { verifier } = await setupTests();
                expect(await verifier.verify(P, root, m0, m1, hre.ethers.dataSlice(signature, 1))).to.be.false;
                expect(await verifier.verify(P, root, m0, m1, hre.ethers.concat([signature, "0x00"]))).to.be.false;
            });
        });
    }

    describe("test signer", () => {
        // The seeds of the keys of the upstream vectors (`evm/gen.py`): `python_key0_*` and `python_key1_*`.
        const seeds = [hre.ethers.hexlify(new Uint8Array(32).fill(9)), hre.ethers.hexlify(new Uint8Array(32).fill(7))];

        for (const { label, P, root, m0, m1, signature } of vectors.filter(({ label }) => /^python_key\d_\d$/.test(label))) {
            it(`reproduces the ${label} vector`, async () => {
                const key = await leanSphincsKey(seeds[Number(label[10])]);
                expect([key.P, key.root]).to.deep.eq([P, root]);
                expect(await key.sign(hre.ethers.concat([m0, hre.ethers.dataSlice(m1, 0, 4)]))).to.eq(signature);
            });
        }

        it("signs messages the verifier accepts", async () => {
            const { verifier } = await setupTests();
            const key = await leanSphincsKey(hre.ethers.randomBytes(32));
            const message = hre.ethers.randomBytes(36);
            const signature = await key.sign(message);
            const [m0, m1] = [hre.ethers.dataSlice(message, 0, 32), hre.ethers.zeroPadBytes(hre.ethers.dataSlice(message, 32), 32)];
            expect(await verifier.verify(key.P, key.root, m0, m1, signature)).to.be.true;
        });
    });
});
