import dotenv from "dotenv";
import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatEthersChaiMatchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import hardhatMocha from "@nomicfoundation/hardhat-mocha";
import { defineConfig } from "hardhat/config";

try {
  dotenv.config({ path: ".env.local", quiet: true });
} catch {}

function normalizePrivateKey(value) {
  if (!value) {
    return undefined;
  }

  return value.startsWith("0x") ? value : `0x${value}`;
}

const DEPLOYER_KEY = normalizePrivateKey(process.env.DEPLOYER_PRIVATE_KEY);
const SEPOLIA_RPC = process.env.SEPOLIA_RPC_URL;
const LOCALHOST_RPC = process.env.LOCALHOST_RPC_URL ?? process.env.BESU_RPC_URL ?? "http://127.0.0.1:8545";

const networks = {
  localhost: {
    type: "http",
    chainType: "l1",
    url: LOCALHOST_RPC,
    chainId: Number.parseInt(process.env.LOCALHOST_CHAIN_ID ?? "1337", 10),
    ...(DEPLOYER_KEY ? { accounts: [DEPLOYER_KEY] } : {}),
  },
};

if (SEPOLIA_RPC && DEPLOYER_KEY) {
  networks.sepolia = {
    type: "http",
    chainType: "l1",
    url: SEPOLIA_RPC,
    accounts: [DEPLOYER_KEY],
  };
}

export default defineConfig({
  plugins: [hardhatEthers, hardhatEthersChaiMatchers, hardhatMocha],

  solidity: {
    profiles: {
      default: {
        version: "0.8.24",
        settings: {
          optimizer: { enabled: true, runs: 200 },
          viaIR: true,
        },
      },
      production: {
        version: "0.8.24",
        settings: {
          optimizer: { enabled: true, runs: 200 },
          viaIR: true,
        },
      },
    },
  },

  paths: {
    sources: "./.generated/contracts",
    tests: "./test",
    scripts: "./scripts",
    cache: "./cache",
    artifacts: "./artifacts",
  },

  networks,
});
