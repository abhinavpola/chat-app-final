import path from "node:path";
import {
  createSeededRng,
  generateLoremMarkdown,
  parsePromptDirectives,
  resolveSimulatorConfig,
} from "../tools/llm-simulator/src/simulator-scenarios.ts";
import { startSimulatorServer } from "../tools/llm-simulator/src/simulator-server.ts";

// Runs entirely inside the production WebView: no host round trips on the frame path.
async function send(prompt: string, probe: boolean, expectedTail: string) {
  const input = document.querySelector("textarea")!;
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const type = (value: string) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      input,
      value,
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const lastMessage = () => Array.from(document.querySelectorAll(".chat-md")).at(-1)?.textContent;
  type(prompt);
  await frame();
  const start = performance.now();
  let previous = start;
  const gaps: number[] = [];
  const probes: number[] = [];
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
  let draft = "";
  let partial = false;
  let due = start + 80;
  do {
    await frame();
    const now = performance.now();
    gaps.push(now - previous);
    previous = now;
    if (now - start > 15000) throw new Error("Response timed out");
    if (probe && now >= due && input.placeholder.startsWith("Queue")) {
      if (!partial) {
        const text = lastMessage();
        partial = !!text?.includes("Simulated Response") && !text.trimEnd().endsWith(expectedTail);
      }
      draft += "x";
      type(draft);
      const scheduled = due;
      requestAnimationFrame(() => probes.push(performance.now() - scheduled));
      due = now + 80;
    }
  } while (input.placeholder.startsWith("Queue"));
  const elapsed = previous - start;
  await frame();
  const answer = lastMessage()?.trimEnd();
  if (
    !answer?.includes(prompt.slice(0, 32)) ||
    !answer?.includes("Pinned") ||
    !answer.endsWith(expectedTail)
  ) {
    throw new Error(`Incomplete response: ${document.body.innerText.slice(-350)}`);
  }
  if (probe && !partial) throw new Error("No intermediate markdown rendered");
  if (input.value !== draft) throw new Error("Lost draft while streaming");
  return { elapsed, gaps, probes };
}

function percentile(values: number[], fraction: number) {
  if (values.length === 0) return null;
  return Math.round(values.toSorted((a, b) => a - b)[Math.ceil(fraction * values.length) - 1]!);
}

const dist = path.resolve(import.meta.dirname, "../apps/app/dist");
const sim = startSimulatorServer({
  port: 0,
  defaults: {
    ttftMs: 0,
    paragraphs: 1,
    chunkMinChars: 4096,
    chunkMaxChars: 4096,
    includeCode: false,
  },
});
const app = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const pathname = new URL(req.url).pathname;
    const file = pathname === "/" ? "/index.html" : pathname;
    return new Response(Bun.file(dist + file));
  },
});

try {
  const errors: string[] = [];
  await using view = new Bun.WebView({
    width: 1280,
    height: 820,
    console(type, ...args) {
      if (type === "error") errors.push(args.join(" "));
    },
  });
  await view.navigate(`${app.url}?simUrl=${encodeURIComponent(sim.responsesUrl)}`);
  for (const name of ["Showcase", "Simulator"]) {
    await view.evaluate(`(async () => {
      for (let i = 0; i < 200; i++) {
        const el = [...document.querySelectorAll("div, span")].find(x => x.textContent.trim() === "${name}");
        if (el) { el.click(); return; }
        await new Promise(r => setTimeout(r, 20));
      }
      throw new Error("Missing ${name}");
    })()`);
  }
  await view.click("textarea");
  let turns = 0;
  const run = async (mode: "seed" | "burst" | "paced") => {
    // The simulator adds the request sequence to its seed. Cancel that for measured turns.
    turns++;
    const prompt =
      mode === "seed"
        ? `History ${turns}`
        : `/sim seed=${1000 - turns} paragraphs=8 chunkmin=4 chunkmax=4 code=true tps=500 burst=${mode === "burst" ? 1 : 0}`;
    const config = resolveSimulatorConfig(sim.getDefaults(), parsePromptDirectives(prompt));
    const markdown = generateLoremMarkdown(config, prompt, createSeededRng(config.seed + turns));
    const tail = mode === "seed" ? "Pinned" : markdown.slice(-50);
    return (await view.evaluate(
      `(${send.toString()})(${JSON.stringify(prompt)},${mode === "paced"},${JSON.stringify(tail)})`,
    )) as Awaited<ReturnType<typeof send>>;
  };
  await run("burst");
  for (const history of [2, 80]) {
    while (turns < history) await run("seed");
    for (const mode of ["burst", "paced"] as const) {
      const samples = [];
      const startTurns = turns;
      for (let i = 0; i < (mode === "burst" ? 5 : 3); i++) samples.push(await run(mode));
      const gaps = samples.flatMap((s) => s.gaps);
      const probes = samples.flatMap((s) => s.probes);
      if (mode === "paced" && !probes.length) throw new Error("No typing samples");
      console.log(
        JSON.stringify({
          workload: `web-${mode}-${startTurns}`,
          mode,
          startTurns,
          elapsedMedianMs: percentile(
            samples.map((s) => s.elapsed),
            0.5,
          ),
          frameP95Ms: percentile(gaps, 0.95),
          worstFrameMs: Math.round(Math.max(...gaps)),
          framesOver25ms: gaps.filter((ms) => ms > 25).length,
          frames: gaps.length,
          inputDeadlineToNextFrameP95Ms: percentile(probes, 0.95) ?? null,
        }),
      );
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  sim.stop();
  void app.stop(true);
}
