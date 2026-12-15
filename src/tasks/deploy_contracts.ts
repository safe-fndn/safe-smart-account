import { task } from "hardhat/config";

// The EIP-7997 deterministic deployment factory, which is also the default factory of `hardhat-deploy`.
const DETERMINISTIC_DEPLOYMENT_FACTORY = "0x4e59b44847b379578588920cA78FbF26c0B4956C";
// The `keccak256` of the runtime code that EIP-7997 requires at the factory address:
// 0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3
const DETERMINISTIC_DEPLOYMENT_FACTORY_CODE_HASH = "0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989";

task("deploy").setAction(async (args, hre, runSuper) => {
    const code = await hre.ethers.provider.getCode(DETERMINISTIC_DEPLOYMENT_FACTORY);
    // `hardhat-deploy` deploys the factory with a keyless (secp256k1-signed) transaction when it is missing. Whoever can
    // forge signatures for its deployer could deploy a different contract at the factory address first, so only allow this
    // on the local Hardhat network, and require the factory to already exist (as a predeploy, for example) everywhere else.
    if (code === "0x" && hre.network.name === "hardhat") {
        return runSuper(args);
    }
    if (hre.ethers.keccak256(code) !== DETERMINISTIC_DEPLOYMENT_FACTORY_CODE_HASH) {
        throw new Error(
            code === "0x"
                ? `EIP-7997 deterministic deployment factory not found at ${DETERMINISTIC_DEPLOYMENT_FACTORY} on network ${hre.network.name}.`
                : `Unexpected code at the EIP-7997 deterministic deployment factory address ${DETERMINISTIC_DEPLOYMENT_FACTORY} on network ${hre.network.name}.`,
        );
    }
    return runSuper(args);
});

task("deploy-contracts", "Deploys and verifies Safe Smart Account contracts").setAction(async (_, hre) => {
    await hre.run("deploy");
    await hre.run("local-verify");
    await hre.run("sourcify");
    // The vendored leanSPHINCS verifier is licensed under `MIT OR Apache-2.0` and not LGPL-3.0 like the rest of the
    // contracts. Verify it with its own license first, as the following verification of all contracts forces the
    // LGPL-3.0 license and skips contracts that are already verified.
    await hre.run("etherscan-verify", { contractName: "LeanSphincs", forceLicense: true, license: "MIT" });
    await hre.run("etherscan-verify", { forceLicense: true, license: "LGPL-3.0" });
});

export {};
