import { parseKeyValueOverrides } from "./simulator-scenarios.ts";
import { startSimulatorServer } from "./simulator-server.ts";

const pairs: Record<string, string> = {};
let port = 4100;

for (const arg of process.argv.slice(2)) {
  if (!arg.startsWith("--")) continue;
  const trimmed = arg.slice(2);
  const eq = trimmed.indexOf("=");
  const key = eq === -1 ? trimmed : trimmed.slice(0, eq);
  const value = eq === -1 ? "true" : trimmed.slice(eq + 1);
  if (key === "port") {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) port = parsed;
  } else {
    pairs[key] = value;
  }
}

const server = startSimulatorServer({
  port,
  defaults: parseKeyValueOverrides(pairs),
});

console.log(`Lorem Ipsum LLM Simulator running on ${server.url}`);
console.log(`  Responses SSE : POST ${server.responsesUrl}`);
console.log(`  Live config   : GET/POST/DELETE ${server.url}/_sim/config`);
console.log(`  Presets       : GET ${server.url}/_sim/presets`);
console.log(`  Active config : ${JSON.stringify(server.getDefaults())}`);
console.log(`  Prompt inline : /sim preset=stutter tps=30 paragraphs=5`);
