import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const imageTag = "circuit-zk-tooling:local";
const command = process.argv.slice(2);
const buildOnly = command[0] === "--build-only";

if (!buildOnly && command.length === 0) {
  console.error("Falta el comando a ejecutar dentro de Docker.");
  process.exit(1);
}

const buildResult = spawnSync("docker", ["build", "-t", imageTag, "."], {
  cwd: projectRoot,
  env: {
    ...process.env,
    DOCKER_BUILDKIT: "0",
  },
  stdio: "inherit",
});

if (buildResult.error) {
  throw buildResult.error;
}

if (buildResult.status !== 0) {
  process.exit(buildResult.status ?? 1);
}

if (buildOnly) {
  process.exit(0);
}

const runResult = spawnSync("docker", ["run", "--rm", imageTag, ...command], {
  cwd: projectRoot,
  stdio: "inherit",
});

if (runResult.error) {
  throw runResult.error;
}

if (runResult.signal !== null) {
  process.kill(process.pid, runResult.signal);
}

process.exit(runResult.status ?? 1);
