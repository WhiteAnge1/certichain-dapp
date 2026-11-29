import { artifacts, deployScript } from "../rocketh/deploy.js";

export default deployScript(
  async env => {
    const { deployer } = env.namedAccounts;
    await env.deploy("CertiChain", { account: deployer, artifact: artifacts.CertiChain });
  },
  { tags: ["CertiChain"] },
);
