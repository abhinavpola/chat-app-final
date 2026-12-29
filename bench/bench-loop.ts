import { mkdir, writeFile } from "node:fs/promises";
import { cpus, release } from "node:os";
import path from "node:path";
import typia from "typia";

const root = path.resolve(import.meta.dirname, "..");
const record = Bun.argv.includes("--record");
const ios = Bun.argv.includes("--ios");
const name = process.env.BENCH_NAME ?? "default";
if (!/^[a-z0-9_-]+$/i.test(name)) throw new Error("Use a simple BENCH_NAME");
const dir = path.join(root, "build", "perf", name);
const baseline = path.join(dir, ios ? "baseline-ios.json" : "baseline.json");
const samples = 3;
const environment = [
  process.platform,
  release(),
  process.arch,
  cpus()[0]?.model,
  Bun.version,
  ios ? (process.env.SIMULATOR_UDID ?? "booted") : "web",
].join("/");
type Report = { environment: string; runs: Record<string, number[]>; observations?: unknown[] };
const parseReport = typia.json.createAssertParse<Report>();
const observations: unknown[] = [];
const current: Report = { environment, runs: {}, observations };
if (record && (await Bun.file(baseline).exists())) {
  throw new Error(`Baseline exists at ${baseline}. Set BENCH_NAME to record a new one.`);
}
const previous = record ? null : parseReport(await Bun.file(baseline).text());
if (previous && previous.environment !== environment)
  throw new Error("Benchmark environment changed");

async function run(args: string[], capture = false) {
  const proc = Bun.spawn([process.execPath, ...args], {
    cwd: root,
    stderr: "inherit",
    stdout: capture ? "pipe" : "inherit",
  });
  const output = capture ? await new Response(proc.stdout).text() : "";
  if ((await proc.exited) !== 0) throw new Error(`${args.join(" ")} failed\n${output}`);
  if (!capture) return;
  for (const line of output.trim().split("\n")) {
    if (!line.startsWith("{")) continue;
    const row = JSON.parse(line) as Record<string, unknown>;
    if (typeof row.workload !== "string") throw new Error(`Invalid result: ${line}`);
    observations.push(row);
    for (const [key, value] of Object.entries(row)) {
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      if (!/(Ms|MiB|KiB)$/.test(key) && key !== "duration" && key !== "peakMounted") continue;
      (current.runs[`${row.workload} / ${key}`] ??= []).push(value);
    }
  }
}

await run(["run", "verify"]);
await run(["run", "export:web"]);
await run(["run", "--cwd", "apps/perf", "export:web"]);
await run(["run", "test:e2e"]);
for (let i = 0; i < samples; i++) {
  console.log(`Performance pass ${i + 1}/${samples}`);
  await run(["bench/bench-core.ts"], true);
  await run(["bench/bench-stress.ts"], true);
  await run(["bench/bench-web.ts"], true);
  await run(["bench/bench-list.ts"], true);
  if (ios) await run(["bench/bench-list.ts", "--ios", ...(i ? ["--skip-build"] : [])], true);
}

function median(values: number[]) {
  if (values.length !== samples) throw new Error("Incomplete benchmark samples");
  return values.toSorted((a, b) => a - b)[1]!;
}

const keys = Object.keys(current.runs).sort();
// A simulator attached to a hardware keyboard can omit keyboardDidShow.
const required = (key: string) => !key.endsWith("keyboardMs");
if (
  keys.length === 0 ||
  (previous &&
    JSON.stringify(keys.filter(required)) !==
      JSON.stringify(Object.keys(previous.runs).filter(required).sort()))
) {
  throw new Error("Workloads changed; record a new baseline");
}
let regressions = 0;
let wins = 0;
for (const key of keys) {
  if (
    !required(key) &&
    (current.runs[key]?.length !== samples || (previous && previous.runs[key]?.length !== samples))
  )
    continue;
  const value = median(current.runs[key]!);
  const before = previous && median(previous.runs[key]!);
  // Tail spikes and allocator/GC samples are diagnostics; do not accept a change on those alone.
  const diagnostic = /worstFrame|p90Ms|forcedGc|peakProcess|keyboardMs|allocatorMiB/.test(key);
  const floor = /frame|web-|duration/i.test(key) ? 2 : 0.0005;
  const significant = before !== null && Math.abs(value - before) > Math.max(floor, before * 0.2);
  let verdict = "";
  if (significant && !diagnostic) {
    if (value > before!) {
      regressions++;
      verdict = "regression";
    } else {
      wins++;
      verdict = "win";
    }
  }
  console.log(
    key,
    before === null ? "" : `${before.toPrecision(4)} ->`,
    value.toPrecision(4),
    verdict,
  );
}
await mkdir(dir, { recursive: true });
const target = record ? baseline : path.join(dir, `candidate-${Date.now()}.json`);
await writeFile(target, JSON.stringify(current, null, 2), { flag: "wx" });
console.log(target);
if (regressions) throw new Error(`${regressions} regression(s); do not keep this candidate`);
if (!record)
  console.log(wins ? `${wins} improvement(s); review before keeping` : "No material change");
