import "@nomicfoundation/hardhat-toolbox";
import type { HardhatUserConfig, HttpNetworkUserConfig } from "hardhat/types";
import { subtask } from "hardhat/config";
import { TASK_COMPILE_GET_REMAPPINGS, TASK_COMPILE_SOLIDITY_GET_SOURCE_NAMES } from "hardhat/builtin-tasks/task-names";
import "hardhat-deploy";
import dotenv from "dotenv";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";

import "./src/tasks/local_verify";
import "./src/tasks/deploy_contracts";
import "./src/tasks/show_codesize";

const argv = yargs(hideBin(process.argv))
    .option("network", {
        type: "string",
        default: "hardhat",
    })
    .help(false)
    .version(false)
    .parseSync();

dotenv.config({ quiet: true });
const {
    NODE_URL,
    INFURA_KEY,
    MNEMONIC,
    ETHERSCAN_API_KEY,
    PK,
    SOLIDITY_VERSION,
    SOLIDITY_SETTINGS,
    HARDHAT_CHAIN_ID,
    HARDHAT_ENABLE_GAS_REPORTER,
} = process.env;

if (["mainnet", "sepolia"].includes(argv.network) && INFURA_KEY === undefined) {
    throw new Error(`Could not find Infura key in env, unable to connect to network ${argv.network}`);
}

const DEFAULT_MNEMONIC = "candy maple cake sugar pudding cream honey rich smooth crumble sweet treat";
const DEFAULT_SOLIDITY_VERSION = "0.7.6";

const sharedNetworkConfig: HttpNetworkUserConfig = {};
if (PK) {
    sharedNetworkConfig.accounts = [PK];
} else {
    sharedNetworkConfig.accounts = {
        mnemonic: MNEMONIC ?? DEFAULT_MNEMONIC,
    };
}
const soliditySettings = SOLIDITY_SETTINGS ? JSON.parse(SOLIDITY_SETTINGS) : undefined;
const proxyCompiler = {
    version: SOLIDITY_VERSION ?? DEFAULT_SOLIDITY_VERSION,
    settings: {
        ...soliditySettings,
        // Our local-verify task recompiles sources from saved deployment metadata and compares the result with onchain bytecode.
        // It requires source text in the metadata. hardhat-deploy enables this for solidity.compilers only,
        // so useLiteralContent must be set explicitly for these overrides.
        metadata: { ...soliditySettings?.metadata, useLiteralContent: true, bytecodeHash: "none" },
    },
};

// The leanSPHINCS verifier is vendored verbatim in `vendor/lean-sphincs` and compiled with its own compiler settings (from
// upstream `evm/foundry.toml`), to the same bytecode as the official build, including the metadata hash. The metadata
// includes the source unit name, `src/LeanSphincs.sol` in the upstream Foundry project, so the file is compiled under that
// name. Hardhat applies its remappings when reading files, without passing them to `solc`, so they don't end up in the
// metadata. See `vendor/lean-sphincs/README.md`.
const LEAN_SPHINCS_SOURCE = "src/LeanSphincs.sol";
const LEAN_SPHINCS_PATH = "vendor/lean-sphincs/src/LeanSphincs.sol";

subtask(TASK_COMPILE_SOLIDITY_GET_SOURCE_NAMES).setAction(async (args, _, runSuper) => {
    const sourceNames: string[] = await runSuper(args);
    return [...sourceNames, LEAN_SPHINCS_SOURCE];
});

subtask(TASK_COMPILE_GET_REMAPPINGS).setAction(async (args, _, runSuper) => {
    const remappings: Record<string, string> = await runSuper(args);
    return { ...remappings, [LEAN_SPHINCS_SOURCE]: LEAN_SPHINCS_PATH };
});

const userConfig: HardhatUserConfig = {
    paths: {
        artifacts: "build/artifacts",
        cache: "build/cache",
        deploy: "src/deploy",
        sources: "contracts",
    },
    typechain: {
        outDir: "typechain-types",
        target: "ethers-v6",
    },
    solidity: {
        compilers: [
            { version: SOLIDITY_VERSION ?? DEFAULT_SOLIDITY_VERSION, settings: soliditySettings },
            { version: DEFAULT_SOLIDITY_VERSION },
        ],
        overrides: {
            [LEAN_SPHINCS_SOURCE]: {
                version: "0.8.39",
                settings: {
                    optimizer: { enabled: true, runs: 1000000 },
                    evmVersion: "cancun",
                    viaIR: true,
                },
            },
            // The factory embeds the proxy's creation code, so both must omit the metadata hash.
            "contracts/proxies/SafeProxy.sol": proxyCompiler,
            "contracts/proxies/SafeProxyFactory.sol": proxyCompiler,
        },
    },
    networks: {
        hardhat: {
            allowUnlimitedContractSize: true,
            blockGasLimit: 100000000,
            gas: 16777216, // EIP-7825 transaction gas limit cap
            chainId: Number(HARDHAT_CHAIN_ID ?? 31337),
        },
        mainnet: {
            ...sharedNetworkConfig,
            url: `https://mainnet.infura.io/v3/${INFURA_KEY}`,
        },
        sepolia: {
            ...sharedNetworkConfig,
            url: `https://sepolia.infura.io/v3/${INFURA_KEY}`,
        },
        gnosis: {
            ...sharedNetworkConfig,
            url: `https://rpc.gnosischain.com`,
        },
        zksync: {
            ...sharedNetworkConfig,
            url: "https://mainnet.era.zksync.io",
        },
        ...(NODE_URL
            ? {
                  custom: {
                      ...sharedNetworkConfig,
                      url: NODE_URL,
                  },
              }
            : {}),
    },
    namedAccounts: {
        deployer: 0,
    },
    mocha: {
        timeout: 2000000,
    },
    etherscan: {
        apiKey: ETHERSCAN_API_KEY,
    },
    gasReporter: {
        enabled: HARDHAT_ENABLE_GAS_REPORTER === "1",
    },
};

export default userConfig;
