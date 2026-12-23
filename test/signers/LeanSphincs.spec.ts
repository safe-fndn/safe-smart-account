import { expect } from "chai";
import { readFileSync } from "fs";
import path from "path";
import hre from "hardhat";
import { getLeanSphincs } from "../utils/setup";
import vectors from "../json/leanSphincsVectors.json";
import { leanSphincsKey } from "../utils/leanSphincs";

// The `keccak256` of the init code (`evm/bytecode/leansphincs_initcode.hex`) and of the runtime code
// (`evm/bytecode/leansphincs.hex`, `LeanSphincs.RUNTIME_CODEHASH`) of <https://github.com/ethereum/lean-sphincs> at
// `v0.2` (`395169f`), so that `CREATE2` deployments of the vendored init code have the same address as of the official
// one.
const OFFICIAL_INIT_CODE_HASH = "0x9fcb03c933fd8ac29bfe772c8a364251a62022f2e58598d7fc67d029854a058c";
const OFFICIAL_RUNTIME_CODE_HASH = "0x7f4f01064748f915da5d2761162d0899c90e50e4071630be24cde7e2200375ba";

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

    it("is deployed from the same init code as the official repository", async () => {
        const initCode = readFileSync(path.join(hre.config.paths.root, "vendor", "lean-sphincs", "leansphincs_initcode.hex"), "utf8");
        expect(hre.ethers.keccak256(`0x${initCode}`)).to.eq(OFFICIAL_INIT_CODE_HASH);
        const { verifier } = await setupTests();
        expect(hre.ethers.keccak256(await hre.ethers.provider.getCode(await verifier.getAddress()))).to.eq(OFFICIAL_RUNTIME_CODE_HASH);
    });

    for (const { label, pk, message, signature } of vectors) {
        describe(label, () => {
            it("accepts the signature", async () => {
                const { verifier } = await setupTests();
                expect(await verifier.verify(pk, message, signature)).to.be.true;
            });

            it("rejects another message", async () => {
                const { verifier } = await setupTests();
                const length = hre.ethers.dataLength(message);
                for (const offset of [0, length - 1]) {
                    expect(await verifier.verify(pk, flipBit(message, offset * 8), signature)).to.be.false;
                }
            });

            it("rejects another key", async () => {
                const { verifier } = await setupTests();
                const length = hre.ethers.dataLength(pk);
                for (const offset of [0, length - 1]) {
                    expect(await verifier.verify(flipBit(pk, offset * 8), message, signature)).to.be.false;
                }
            });

            it("rejects a tampered signature", async () => {
                const { verifier } = await setupTests();
                const length = hre.ethers.dataLength(signature);
                for (const offset of [0, length >> 1, length - 1]) {
                    expect(await verifier.verify(pk, message, flipBit(signature, offset * 8))).to.be.false;
                }
            });

            it("reverts for arguments of another length", async () => {
                const { verifier } = await setupTests();
                await expect(verifier.verify(pk, message, hre.ethers.dataSlice(signature, 1))).to.be.reverted;
                await expect(verifier.verify(pk, message, hre.ethers.concat([signature, "0x00"]))).to.be.reverted;
                await expect(verifier.verify(hre.ethers.dataSlice(pk, 1), message, signature)).to.be.reverted;
                await expect(verifier.verify(pk, hre.ethers.dataSlice(message, 1), signature)).to.be.reverted;
            });
        });
    }

    describe("test signer", () => {
        // The seeds of the keys of the upstream vectors (`evm/gen.py` at `127faea`): `python_key0_*` and `python_key1_*`.
        const seeds = [hre.ethers.hexlify(new Uint8Array(32).fill(9)), hre.ethers.hexlify(new Uint8Array(32).fill(7))];

        for (const { label, pk, message, signature } of vectors.filter(({ label }) => /^python_key\d_\d$/.test(label))) {
            it(`reproduces the ${label} vector`, async () => {
                const key = await leanSphincsKey(seeds[Number(label[10])]);
                expect(key.pk).to.eq(pk);
                expect(await key.sign(message)).to.eq(signature);
            });
        }

        it("signs messages the verifier accepts", async () => {
            const { verifier } = await setupTests();
            const key = await leanSphincsKey(hre.ethers.randomBytes(32));
            const message = hre.ethers.randomBytes(40);
            const signature = await key.sign(message);
            expect(await verifier.verify(key.pk, message, signature)).to.be.true;
        });
    });
});
