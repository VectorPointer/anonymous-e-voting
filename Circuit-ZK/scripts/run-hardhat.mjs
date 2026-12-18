import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

function isSupportedHardhatNode(version) {
  const [majorStr = "0", minorStr = "0", patchStr = "0"] = version.split(".");
  const major = Number.parseInt(majorStr, 10);
  const minor = Number.parseInt(minorStr, 10);
  const patch = Number.parseInt(patchStr, 10);

  if (!Number.isInteger(major) || !Number.isInteger(minor) || !Number.isInteger(patch)) {
    return true;
  }

  if (major % 2 === 1) {
    return false;
  }

  if (major < 22) {
    return false;
  }

  if (major > 22) {
    return true;
  }

  return minor >= 10 && patch >= 0;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const hardhatCli = path.resolve(projectRoot, "node_modules", "hardhat", "dist", "src", "cli.js");
const args = process.argv.slice(2);

if (process.env.CIRCUIT_ZK_IN_DOCKER !== "1" && !isSupportedHardhatNode(process.versions.node)) {
  const dockerRunner = path.resolve(__dirname, "run-in-docker.mjs");
  const dockerResult = spawnSync(process.execPath, [dockerRunner, "node", "./scripts/run-hardhat.mjs", ...args], {
    cwd: projectRoot,
    stdio: "inherit",
  });

  if (dockerResult.error) {
    throw dockerResult.error;
  }

  if (dockerResult.signal !== null) {
    process.kill(process.pid, dockerResult.signal);
  }

  process.exit(dockerResult.status ?? 1);
}

const result = spawnSync(process.execPath, [hardhatCli, ...args], {
  cwd: projectRoot,
  stdio: "inherit",
});

if (result.error) {
  throw result.error;
}

if (result.signal !== null) {
  process.kill(process.pid, result.signal);
}

process.exit(result.status ?? 1);
