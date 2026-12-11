import { SphincsSecretKey } from "@kevaundray/lean-pq";
import { BytesLike, getBytes, hexlify, zeroPadBytes } from "ethers";

/**
 * A leanSPHINCS key for tests, from the leanVM Node.js bindings.
 */
export interface LeanSphincsKey {
    /** The first half of the 36-byte public key (`PK.seed`), at the start of its word as the verifier takes it. */
    P: string;
    /** The second half of the 36-byte public key (`PK.root`), at the start of its word as the verifier takes it. */
    root: string;
    /** Signs a 36-byte message, returning the 5646-byte signature. */
    sign: (message: BytesLike) => Promise<string>;
}

export const leanSphincsKey = async (seed: BytesLike): Promise<LeanSphincsKey> => {
    const key = await SphincsSecretKey.fromSeed(Buffer.from(getBytes(seed)));
    const publicKey = key.publicKey;
    return {
        P: zeroPadBytes(publicKey.subarray(0, 18), 32),
        root: zeroPadBytes(publicKey.subarray(18, 36), 32),
        sign: async (message) => hexlify(await key.sign(Buffer.from(getBytes(message)))),
    };
};
