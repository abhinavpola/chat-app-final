import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";
import {
  startSimulatorServer,
  type StartedSimulatorServer,
} from "../tools/llm-simulator/src/simulator-server.ts";

const OPENWEBUI_DIST = path.resolve(import.meta.dirname, "../examples/openwebui/dist");
const LIBRECHAT_DIST = path.resolve(import.meta.dirname, "../examples/librechat/dist");

function serveStaticDir(distDir: string) {
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
      const file = Bun.file(path.join(distDir, rel));
      if (await file.exists()) return new Response(file);
      return new Response(Bun.file(path.join(distDir, "index.html")));
    },
  });
}

let owuiServer: ReturnType<typeof Bun.serve>;
let libreServer: ReturnType<typeof Bun.serve>;
let simServer: StartedSimulatorServer;

beforeAll(() => {
  simServer = startSimulatorServer({
    port: 0,
    defaults: { ttftMs: 10, tokensPerSec: 260 },
  });
  owuiServer = serveStaticDir(OPENWEBUI_DIST);
  libreServer = serveStaticDir(LIBRECHAT_DIST);
});

afterAll(() => {
  simServer.stop();
  void owuiServer.stop(true);
  void libreServer.stop(true);
});

async function waitForText(
  view: InstanceType<typeof Bun.WebView>,
  needle: string,
  timeoutMs = 8000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const text = String(await view.evaluate("document.body ? document.body.innerText : ''"));
    if (text.includes(needle)) return text;
    await Bun.sleep(50);
  }
  const last = String(await view.evaluate("document.body ? document.body.innerText : ''"));
  throw new Error(`Timed out waiting for "${needle}". Page text:\n${last.slice(0, 800)}`);
}

async function clickText(view: InstanceType<typeof Bun.WebView>, exactLabel: string) {
  const clicked = await view.evaluate(`(() => {
    const nodes = [...document.querySelectorAll("div, span, button")];
    const target = nodes.reverse().find((el) => el.textContent?.trim() === ${JSON.stringify(exactLabel)});
    if (!target) return false;
    target.click();
    return true;
  })()`);
  expect(clicked).toBe(true);
}

async function submitComposer(view: InstanceType<typeof Bun.WebView>, text: string) {
  await view.click("textarea");
  await view.type(text);
  await Bun.sleep(40);
  const prevented = await view.evaluate(`(() => {
    const ta = document.querySelector("textarea");
    if (!ta) throw new Error("textarea missing");
    const ev = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
    ta.dispatchEvent(ev);
    return ev.defaultPrevented;
  })()`);
  expect(prevented).toBe(true);
}

async function runCloneStories(opts: {
  readonly name: string;
  readonly slug: string;
  readonly server: ReturnType<typeof Bun.serve>;
  readonly welcomeNeedle: string;
  readonly defaultModelLabel: string;
  readonly expectedBgHex: string;
}) {
  const consoleErrors: string[] = [];
  await using view = new Bun.WebView({
    width: 1280,
    height: 820,
    console(type, ...args) {
      if (type === "error") consoleErrors.push(args.join(" "));
    },
  });

  // Boot with demo model (without simUrl query override) for instant stories 1–3
  await view.navigate(`http://127.0.0.1:${opts.server.port}/`);
  await waitForText(view, opts.welcomeNeedle);
  await waitForText(view, "Today");
  await waitForText(view, "Yesterday");

  // Story 1: Empty / Welcome screen screenshot
  await Bun.write(`/tmp/${opts.slug}-story1-welcome.png`, await view.screenshot());

  // Story 2: ACP v2 Diff + @pierre/words GFM table + syntax-highlighted code + right Diffs/Artifacts panel
  await submitComposer(view, "review diff for reducer");
  await waitForText(view, "Edit packages/core/src/reducer.ts");
  await waitForText(view, "Pure deterministic state transition");
  await waitForText(view, "selectActiveBranch");
  await Bun.sleep(120);
  await Bun.write(`/tmp/${opts.slug}-story2-diff.png`, await view.screenshot());

  // Verify real DOM table was rendered by @pierre/words
  const tableRows = Number(await view.evaluate("document.querySelectorAll('table tr').length"));
  expect(tableRows).toBeGreaterThanOrEqual(4);

  // Story 3: Edit & Fork Branching (< 1/2 >)
  await clickText(view, "Edit");
  await Bun.sleep(60);
  await view.evaluate(`(() => {
    const areas = [...document.querySelectorAll("textarea")];
    const editArea = areas.find((a) => a.value.includes("review diff"));
    if (!editArea) throw new Error("edit textarea not found");
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    setter?.call(editArea, "explain core reducer architecture");
    editArea.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await clickText(view, "Save & Submit");
  await waitForText(view, "2/2");
  await waitForText(view, "explain core reducer architecture");
  await Bun.sleep(120);
  await Bun.write(`/tmp/${opts.slug}-story3-branch.png`, await view.screenshot());

  // Story 4: Permission Gate + Queued Follow-Up Auto-Drain + Live HTTP SSE Simulator Stream
  await submitComposer(view, "test permission gate");
  await waitForText(view, "PERMISSION REQUIRED");
  await submitComposer(view, "queued follow-up after gate");
  await waitForText(view, "QUEUED (1)");
  await clickText(view, "Allow once");
  await waitForText(view, "Permission resolved with allow_once");
  await waitForText(view, "queued follow-up after gate");

  // Reload with ?simUrl=... so live Bun.serve Simulator SSE drives a real HTTP stream
  await view.navigate(
    `http://127.0.0.1:${opts.server.port}/?simUrl=${encodeURIComponent(simServer.responsesUrl)}`,
  );
  await waitForText(view, "Simulator SSE");
  await submitComposer(view, "/sim preset=tools ttft=10 tps=600 paragraphs=1");
  await waitForText(view, "Simulated Response (tools)");
  await waitForText(view, "lookup_docs");
  await waitForText(view, "449 MiB/s");
  await Bun.sleep(140);
  await Bun.write(`/tmp/${opts.slug}-story4-stream.png`, await view.screenshot());

  expect(consoleErrors).toEqual([]);
}

describe("Example Chat Clones — Multi-Story Bun.WebView E2E", () => {
  test("Open WebUI clone passes all 4 user stories with zero console errors", async () => {
    await runCloneStories({
      name: "Open WebUI",
      slug: "openwebui",
      server: owuiServer,
      welcomeNeedle: "llama3.3:70b",
      defaultModelLabel: "llama3.3:70b",
      expectedBgHex: "#212121",
    });
  }, 25000);

  test("LibreChat / Claude Editorial clone passes all 4 user stories with zero console errors", async () => {
    await runCloneStories({
      name: "LibreChat Editorial",
      slug: "librechat",
      server: libreServer,
      welcomeNeedle: "What are we building today?",
      defaultModelLabel: "Claude 3.7 Sonnet",
      expectedBgHex: "#FAF9F5",
    });
  }, 25000);
});
