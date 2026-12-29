import { Glob } from "bun";
import { transformSync } from "oxc-transform-react";

const patterns = [
  "packages/react/src/**/*.{ts,tsx}",
  "packages/ui/src/**/*.{ts,tsx}",
  "packages/workbench/src/**/*.{ts,tsx}",
  "apps/app/src/**/*.{ts,tsx}",
  "apps/perf/src/**/*.{ts,tsx}",
  "apps/personal-agent/src/**/*.{ts,tsx}",
];

const files: string[] = [];
for (const pattern of patterns) {
  for await (const file of new Glob(pattern).scan(".")) {
    if (!file.endsWith(".d.ts")) files.push(file);
  }
}
files.sort();

const started = performance.now();
let compiled = 0;
let totalSlots = 0;
const failures: string[] = [];

for (const file of files) {
  const source = await Bun.file(file).text();
  const result = transformSync(file, source, {
    reactCompiler: {
      target: "19",
      reportDiagnostics: true,
      reportCompilationOutcomes: true,
    },
    jsx: { runtime: "automatic" },
  });

  for (const outcome of result.compilationOutcomes ?? []) {
    if (outcome.kind === "compiled") {
      compiled += 1;
      totalSlots += outcome.memoSlots ?? 0;
      continue;
    }
    if (outcome.kind === "optedOut") continue;
    const line = source.slice(0, outcome.start).split("\n").length;
    failures.push(`${file}:${line} [${outcome.kind}] ${outcome.reason ?? "unknown reason"}`);
  }

  for (const error of result.errors) {
    failures.push(`${file} [${error.severity}] ${error.message}`);
  }
}

const elapsedMs = (performance.now() - started).toFixed(1);
if (failures.length > 0) {
  console.error(`React Compiler audit failed (${failures.length} issue(s) in ${elapsedMs} ms):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `✓ Oxc React Compiler: ${compiled} components/hooks compiled across ${files.length} files (${totalSlots} memo slots) in ${elapsedMs} ms`,
);
