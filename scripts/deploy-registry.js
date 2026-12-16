import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { ethers } from "ethers";

dotenv.config({ quiet: true });

const ARC_TESTNET_CHAIN_ID = 5042002n;
const EXPLORER_URL = "https://explorer.testnet.arc.io";
const RPC_URL = process.env.ARC_RPC_URL?.trim();
const PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY?.trim();

async function main() {
  if (!RPC_URL) {
    throw new Error("Missing ARC_RPC_URL in .env.");
  }
  if (!PRIVATE_KEY) {
    throw new Error("Missing DEPLOYER_PRIVATE_KEY in .env.");
  }

  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const artifactPath = path.join(
    projectRoot,
    "artifacts",
    "contracts",
    "FixLoopRegistry.sol",
    "FixLoopRegistry.json"
  );

  let artifact;
  try {
    artifact = JSON.parse(await readFile(artifactPath, "utf8"));
  } catch {
    throw new Error("Artifact not found. Run `npm run compile` first.");
  }

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const network = await provider.getNetwork();
  if (network.chainId !== ARC_TESTNET_CHAIN_ID) {
    throw new Error("ARC_RPC_URL is not Arc Testnet (chain ID 5042002).");
  }

  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const contract = await factory.deploy();
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  console.log(address);
  console.log(`${EXPLORER_URL}/address/${address}`);
}

main().catch((error) => {
  const message = error?.message || "Deployment failed.";
  const safeMessage =
    PRIVATE_KEY && message.includes(PRIVATE_KEY)
      ? "Deployment failed. Check your .env values and network connection."
      : message;
  console.error(safeMessage);
  process.exitCode = 1;
});
