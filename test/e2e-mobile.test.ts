import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  startSimulatorServer,
  type StartedSimulatorServer,
} from "../tools/llm-simulator/src/simulator-server.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const OPENWEBUI_DIST = path.join(ROOT, "examples/openwebui/dist");
const LIBRECHAT_DIST = path.join(ROOT, "examples/librechat/dist");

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
    defaults: { ttftMs: 10, tokensPerSec: 280 },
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

async function verifyMobileViewportClone(opts: {
  readonly slug: string;
  readonly server: ReturnType<typeof Bun.serve>;
  readonly welcomeNeedle: string;
  readonly sidebarNeedle: string;
  readonly drawerButtonLabel: string;
}) {
  const consoleErrors: string[] = [];
  await using view = new Bun.WebView({
    width: 393,
    height: 852,
    console(type, ...args) {
      if (type === "error") consoleErrors.push(args.join(" "));
    },
  });

  await view.navigate(`http://127.0.0.1:${opts.server.port}/`);
  await waitForText(view, opts.welcomeNeedle);

  // 1. Mobile welcome: sidebar MUST start closed (not crushing the 393px viewport!)
  const initialText = String(await view.evaluate("document.body.innerText"));
  expect(initialText.includes(opts.sidebarNeedle)).toBe(false);
  const overflowX = Number(
    await view.evaluate("document.documentElement.scrollWidth - window.innerWidth"),
  );
  expect(overflowX).toBeLessThanOrEqual(2);
  await Bun.write(`/tmp/${opts.slug}-mobile-1-welcome.png`, await view.screenshot());

  // 2. Tap drawer button -> slide-over sidebar opens with time-grouped threads
  await clickText(view, "◧");
  await waitForText(view, opts.sidebarNeedle);
  await waitForText(view, "Today");
  await Bun.sleep(80);
  await Bun.write(`/tmp/${opts.slug}-mobile-2-sidebar.png`, await view.screenshot());

  // Close sidebar
  await clickText(view, "◧");
  await Bun.sleep(60);

  // 3. Submit diff story -> full-screen mobile Diffs/Artifacts overlay sheet opens cleanly
  await submitComposer(view, "review diff for reducer");
  await waitForText(view, "Pure deterministic state transition");
  await Bun.sleep(100);
  await Bun.write(`/tmp/${opts.slug}-mobile-3-diff-sheet.png`, await view.screenshot());

  // Close full-screen diff sheet -> verify chat stream with @pierre/words table & code block
  await clickText(view, "×");
  await waitForText(view, "selectActiveBranch");
  await Bun.sleep(100);
  await Bun.write(`/tmp/${opts.slug}-mobile-4-chat.png`, await view.screenshot());

  expect(consoleErrors).toEqual([]);
}

describe("Mobile Verification — Responsive 393x852 + Hermes Native Bundle Integrity", () => {
  test("Open WebUI mobile portrait (393x852): compact welcome, slide-over drawer, full-screen diff sheet, zero overflow", async () => {
    await verifyMobileViewportClone({
      slug: "openwebui",
      server: owuiServer,
      welcomeNeedle: "llama3.3:70b",
      sidebarNeedle: "SQLite WAL tuning",
      drawerButtonLabel: "Diffs",
    });
  }, 20000);

  test("LibreChat Editorial mobile portrait (393x852): compact welcome, slide-over drawer, full-screen artifacts sheet, zero overflow", async () => {
    await verifyMobileViewportClone({
      slug: "librechat",
      server: libreServer,
      welcomeNeedle: "What are we building today?",
      sidebarNeedle: "Drafting RFC",
      drawerButtonLabel: "Artifacts",
    });
  }, 20000);

  test("Hermes native iOS bundle resolves .native.tsx (EnrichedMarkdownText) with zero @pierre/words WASM leakage", async () => {
    const outDir = path.join(ROOT, "examples/librechat/dist-ios-test");
    try {
      const proc = Bun.spawnSync(
        [
          "bun",
          "run",
          "--cwd",
          "examples/librechat",
          "expo",
          "export",
          "--platform",
          "ios",
          "--output-dir",
          outDir,
        ],
        { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
      );
      expect(proc.exitCode).toBe(0);
      const jsDir = path.join(outDir, "_expo/static/js/ios");
      const hbc = fs.readdirSync(jsDir).find((f) => f.endsWith(".hbc"));
      expect(hbc).toBeDefined();
      const buf = fs.readFileSync(path.join(jsDir, hbc!));
      expect(buf.includes("EnrichedMarkdownText")).toBe(true);
      expect(buf.includes("pierreDark")).toBe(false);
      expect(buf.includes("createHighlightsPlugin")).toBe(false);
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }, 60000);
});
