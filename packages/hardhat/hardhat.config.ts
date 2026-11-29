import hardhatToolbox from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { defineConfig, overrideTask } from "hardhat/config";
import HardhatDeploy from "hardhat-deploy";
import generateTsAbis from "./scripts/generateTsAbis.js";

export default defineConfig({
  plugins: [hardhatToolbox, HardhatDeploy],
  solidity: {
    version: "0.8.30",
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
  generateTypedArtifacts: {
    destinations: [{ folder: "./generated", mode: "typescript" }],
  },
  networks: {
    default: { type: "http", url: "http://127.0.0.1:18545", chainId: 31338 },
    hardhat: { type: "edr-simulated", chainId: 31338 },
  },
  tasks: [
    overrideTask("deploy")
      .setInlineAction(async (args, _hre, runSuper) => {
        await runSuper(args);
        await generateTsAbis();
      })
      .build(),
  ],
});
