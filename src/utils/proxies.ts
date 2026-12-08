import { ethers, BigNumberish } from "ethers";
import { SafeProxyFactory } from "../../typechain-types";

/**
 * The prefix prepended to the `CREATE2` salt preimage of the `*L2` proxy factory functions.
 */
const L2_SALT_PREFIX = ethers.hexlify(ethers.toUtf8Bytes("L2"));

const calculateCreate2Address = async (factory: SafeProxyFactory, singleton: string, salt: string) => {
    const factoryAddress = await factory.getAddress();
    const proxyCreationCode = await factory.proxyCreationCode();
    const deploymentCode = ethers.solidityPacked(["bytes", "uint256"], [proxyCreationCode, singleton]);
    return ethers.getCreate2Address(factoryAddress, salt, ethers.keccak256(deploymentCode));
};

/**
 * Calculates the address of a proxy created with `createProxyWithNonce`.
 */
export const calculateProxyAddress = async (factory: SafeProxyFactory, singleton: string, initializer: string, nonce: number | string) => {
    const salt = ethers.solidityPackedKeccak256(["bytes32", "uint256"], [ethers.keccak256(initializer), nonce]);
    return calculateCreate2Address(factory, singleton, salt);
};

/**
 * Calculates the address of a proxy created with `createProxyWithNonceL2`.
 */
export const calculateProxyAddressL2 = async (
    factory: SafeProxyFactory,
    singleton: string,
    initializer: string,
    nonce: number | string,
) => {
    const salt = ethers.solidityPackedKeccak256(["bytes2", "bytes32", "uint256"], [L2_SALT_PREFIX, ethers.keccak256(initializer), nonce]);
    return calculateCreate2Address(factory, singleton, salt);
};

/**
 * Calculates the address of a proxy created with `createChainSpecificProxyWithNonce`.
 */
export const calculateChainSpecificProxyAddress = async (
    factory: SafeProxyFactory,
    singleton: string,
    initializer: string,
    nonce: number | string,
    chainId: BigNumberish,
) => {
    const salt = ethers.solidityPackedKeccak256(["bytes32", "uint256", "uint256"], [ethers.keccak256(initializer), nonce, chainId]);
    return calculateCreate2Address(factory, singleton, salt);
};

/**
 * Calculates the address of a proxy created with `createChainSpecificProxyWithNonceL2`.
 */
export const calculateChainSpecificProxyAddressL2 = async (
    factory: SafeProxyFactory,
    singleton: string,
    initializer: string,
    nonce: number | string,
    chainId: BigNumberish,
) => {
    const salt = ethers.solidityPackedKeccak256(
        ["bytes2", "bytes32", "uint256", "uint256"],
        [L2_SALT_PREFIX, ethers.keccak256(initializer), nonce, chainId],
    );
    return calculateCreate2Address(factory, singleton, salt);
};
