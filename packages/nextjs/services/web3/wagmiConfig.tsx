import { http } from "viem";
import { createConfig } from "wagmi";
import { injected } from "wagmi/connectors";
import scaffoldConfig, { certiChainNetwork } from "~~/scaffold.config";

export const enabledChains = scaffoldConfig.targetNetworks;

export const wagmiConfig = createConfig({
  chains: enabledChains,
  connectors: [injected({ target: "metaMask" })],
  ssr: true,
  pollingInterval: scaffoldConfig.pollingInterval,
  transports: { [certiChainNetwork.id]: http() },
});
