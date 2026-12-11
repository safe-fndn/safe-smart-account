import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployer: deployerAccount } = await hre.getNamedAccounts();

    const verifier = await hre.deployments.deploy("LeanSphincs", {
        from: deployerAccount,
        args: [],
        log: true,
        deterministicDeployment: true,
    });

    await hre.deployments.deploy("LeanSphincsSignerFactory", {
        from: deployerAccount,
        args: [verifier.address],
        log: true,
        deterministicDeployment: true,
    });
};

deploy.tags = ["signers", "l2-suite", "main-suite"];
export default deploy;
