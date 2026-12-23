import { readFileSync } from "fs";
import path from "path";
import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployer: deployerAccount } = await hre.getNamedAccounts();

    // The leanSPHINCS verifier is written in assembly and vendored as init code, without source (see
    // `vendor/lean-sphincs/README.md`). It is deployed from that init code, with the `ILeanSphincs` ABI.
    const { abi } = await hre.artifacts.readArtifact("ILeanSphincs");
    const bytecode = `0x${readFileSync(path.join(hre.config.paths.root, "vendor", "lean-sphincs", "leansphincs_initcode.hex"), "utf8").trim()}`;
    const verifier = await hre.deployments.deploy("LeanSphincs", {
        contract: { abi, bytecode },
        from: deployerAccount,
        args: [],
        log: true,
        deterministicDeployment: true,
    });

    const signerSingleton = await hre.deployments.deploy("LeanSphincsSigner", {
        from: deployerAccount,
        args: [verifier.address],
        log: true,
        deterministicDeployment: true,
    });

    await hre.deployments.deploy("LeanSphincsSignerFactory", {
        from: deployerAccount,
        args: [signerSingleton.address],
        log: true,
        deterministicDeployment: true,
    });
};

deploy.tags = ["signers", "l2-suite", "main-suite"];
export default deploy;
