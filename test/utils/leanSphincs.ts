import { SphincsSecretKey } from "@kevaundray/lean-pq";
import { BytesLike, dataSlice, getBytes, hexlify } from "ethers";

/**
 * A leanSPHINCS key for tests, from the leanVM Node.js bindings.
 */
export interface LeanSphincsKey {
    /** The 40-byte public key, as the verifier takes it. */
    pk: string;
    /** The first half of the public key (`PK.seed`), 20 bytes, as the signer takes it. */
    pubkeySeed: string;
    /** The second half of the public key (`PK.root`), 20 bytes, as the signer takes it. */
    pubkeyRoot: string;
    /** Signs a 40-byte message, returning the 6772-byte signature. */
    sign: (message: BytesLike) => Promise<string>;
}

export const leanSphincsKey = async (seed: BytesLike): Promise<LeanSphincsKey> => {
    const key = await SphincsSecretKey.fromSeed(Buffer.from(getBytes(seed)));
    const pk = hexlify(key.publicKey);
    return {
        pk,
        pubkeySeed: dataSlice(pk, 0, 20),
        pubkeyRoot: dataSlice(pk, 20, 40),
        sign: async (message) => hexlify(await key.sign(Buffer.from(getBytes(message)))),
    };
};
