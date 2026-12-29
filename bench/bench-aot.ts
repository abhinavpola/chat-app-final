import path from "node:path";
import { parseSseStream } from "../packages/adapter-responses/src/sse-stream.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const SIM_SRC = path.join(ROOT, "tools/llm-simulator/src/cli.ts");
const SIM_BIN = path.join(ROOT, "build/bin/llm-simulator");

const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)]!;

async function spawnSim(cmd: string, args: readonly string[]) {
  const t0 = performance.now();
  const proc = Bun.spawn([cmd, ...args, "--port=0", "--preset=fast", "--ttft=0", "--tps=100000"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const reader = proc.stdout.getReader();
  const decoder = new TextDecoder();
  let out = "";
  let url = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      out += decoder.decode(value, { stream: true });
      const m = /http:\/\/127\.0\.0\.1:\d+/.exec(out);
      if (m !== null) {
        url = m[0];
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const res = await fetch(`${url}/_sim/presets`);
  if (!res.ok) throw new Error(`Simulator health check failed: ${res.status}`);
  const readyMs = performance.now() - t0;
  return { proc, url, readyMs };
}

async function rssOfPid(pid: number): Promise<number> {
  const out = await new Response(Bun.spawn(["ps", "-o", "rss=", "-p", String(pid)]).stdout).text();
  return +(Number(out.trim()) / 1024).toFixed(2);
}

async function benchSimulator(label: string, cmd: string, args: readonly string[]) {
  const coldMs: number[] = [];
  for (let i = 0; i < 7; i++) {
    const { proc, readyMs } = await spawnSim(cmd, args);
    coldMs.push(readyMs);
    proc.kill();
    await proc.exited;
  }

  const { proc, url } = await spawnSim(cmd, args);
  const concurrentMs: number[] = [];
  let totalFrames = 0;
  let rssAfter: number;
  try {
    const runBatch = async (agents: number) => {
      const t0 = performance.now();
      let frames = 0;
      await Promise.all(
        Array.from({ length: agents }, async (_, idx) => {
          const res = await fetch(`${url}/v1/responses`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              model: "sim",
              input: `/sim paragraphs=2 tps=100000 ttft=0 seed=${idx} code=false table=false reasoning=false tools=false`,
            }),
          });
          if (!res.ok || res.body === null) throw new Error(`HTTP ${res.status}`);
          for await (const frame of parseSseStream(res.body)) {
            if (frame.data.length > 0) frames++;
          }
        }),
      );
      return { ms: performance.now() - t0, frames };
    };
    await runBatch(20);
    for (let r = 0; r < 5; r++) {
      const res = await runBatch(100);
      concurrentMs.push(res.ms);
      totalFrames = res.frames;
    }
    rssAfter = await rssOfPid(proc.pid);
  } finally {
    proc.kill();
    await proc.exited;
  }

  return {
    workload: `simulator-${label}`,
    coldStartMedianMs: +median(coldMs).toFixed(2),
    concurrent100AgentsMs: +median(concurrentMs).toFixed(2),
    framesPerBatch: totalFrames,
    rssAfter100AgentsMiB: rssAfter,
  };
}

if (!(await Bun.file(SIM_BIN).exists())) {
  throw new Error("Run `bun run build:aot` before `bun run bench:aot`");
}

// Pass --config=/dev/null so JIT measurements exclude repo bunfig.toml's ttsc preload.
console.log(
  JSON.stringify(await benchSimulator("jit", process.execPath, ["--config=/dev/null", SIM_SRC])),
);
console.log(JSON.stringify(await benchSimulator("aot-trim", SIM_BIN, [])));
