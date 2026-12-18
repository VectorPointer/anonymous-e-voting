import { mkdirSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const benchesDir = path.join(projectRoot, "crypto-core", "benches");
const flamegraphDir = path.join(benchesDir, "flamegraph");
const manifestPath = path.join(projectRoot, "crypto-core", "Cargo.toml");
const supportedBenches = new Set(["vote_pipeline", "component_costs"]);

function usage() {
  console.error(
    `Uso: node ./scripts/run-flamegraph-bench.mjs <bench>\n\nBenches soportados: ${[...supportedBenches].join(", ")}`,
  );
}

const [benchName] = process.argv.slice(2);

if (!benchName || !supportedBenches.has(benchName)) {
  usage();
  process.exit(1);
}

const benchOutputDir = path.join(flamegraphDir, benchName);
mkdirSync(benchOutputDir, { recursive: true });

const svgOutput = path.join(benchOutputDir, "flamegraph.svg");
const perfOutput = path.join(benchOutputDir, "perf.data");

rmSync(svgOutput, { force: true });
rmSync(perfOutput, { force: true });

const cargoArgs = [
  "flamegraph",
  "--manifest-path",
  manifestPath,
  "--bench",
  benchName,
  "--output",
  svgOutput,
  "--title",
  `crypto-core flamegraph: ${benchName}`,
  "--notes",
  `Generated with cargo flamegraph for bench ${benchName}`,
];

const result = spawnSync("cargo", cargoArgs, {
  cwd: benchOutputDir,
  stdio: "inherit",
});

if (result.error) {
  throw result.error;
}

if (result.signal !== null) {
  process.kill(process.pid, result.signal);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`\nFlamegraph generado: ${path.relative(projectRoot, svgOutput)}`);
if (existsSync(perfOutput)) {
  console.log(`Perf data guardado en: ${path.relative(projectRoot, perfOutput)}`);
}
