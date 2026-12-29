import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";
import {
  startSimulatorServer,
  type StartedSimulatorServer,
} from "../tools/llm-simulator/src/simulator-server.ts";
import {
  decodePng,
  diffPngBytes,
  encodePng,
  measureHexColorCoverage,
  type PixelRect,
} from "../tools/pixel-diff/src/pixel-diff.ts";

const EXAMPLES_ROOT = path.resolve(import.meta.dirname, "../examples");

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

type ServerMap = {
  cursor: ReturnType<typeof Bun.serve>;
  perplexity: ReturnType<typeof Bun.serve>;
  slack: ReturnType<typeof Bun.serve>;
  codex: ReturnType<typeof Bun.serve>;
  arena: ReturnType<typeof Bun.serve>;
};

let servers: ServerMap;
let simServer: StartedSimulatorServer;

beforeAll(() => {
  simServer = startSimulatorServer({
    port: 0,
    defaults: { ttftMs: 10, tokensPerSec: 280 },
  });
  servers = {
    cursor: serveStaticDir(path.join(EXAMPLES_ROOT, "cursor-agent/dist")),
    perplexity: serveStaticDir(path.join(EXAMPLES_ROOT, "perplexity/dist")),
    slack: serveStaticDir(path.join(EXAMPLES_ROOT, "slack-ai/dist")),
    codex: serveStaticDir(path.join(EXAMPLES_ROOT, "codex-inbox/dist")),
    arena: serveStaticDir(path.join(EXAMPLES_ROOT, "arena-spotlight/dist")),
  };
});

afterAll(() => {
  simServer.stop();
  for (const s of Object.values(servers)) {
    void s.stop(true);
  }
});

async function waitForText(
  view: InstanceType<typeof Bun.WebView>,
  needle: string,
  timeoutMs = 10000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const text = String(await view.evaluate("document.body ? document.body.innerText : ''"));
    if (text.includes(needle)) return text;
    await Bun.sleep(50);
  }
  const last = String(await view.evaluate("document.body ? document.body.innerText : ''"));
  throw new Error(`Timed out waiting for "${needle}". Page text:\n${last.slice(0, 900)}`);
}

async function clickExactText(view: InstanceType<typeof Bun.WebView>, label: string) {
  const clicked = await view.evaluate(`(() => {
    const nodes = [...document.querySelectorAll("div, span, button")];
    const target = nodes.reverse().find((el) => el.textContent?.trim() === ${JSON.stringify(label)});
    if (!target) return false;
    target.click();
    return true;
  })()`);
  expect(clicked).toBe(true);
}

async function clickMatchingText(view: InstanceType<typeof Bun.WebView>, prefix: string) {
  const clicked = await view.evaluate(`(() => {
    const nodes = [...document.querySelectorAll("div, span, button")];
    const target = nodes.reverse().find((el) => {
      const t = el.textContent?.trim() ?? "";
      return t.startsWith(${JSON.stringify(prefix)}) && el.children.length === 0;
    });
    if (!target) return false;
    target.click();
    return true;
  })()`);
  expect(clicked).toBe(true);
}

async function submitTextarea(
  view: InstanceType<typeof Bun.WebView>,
  text: string,
  selector = "textarea",
) {
  await view.click(selector);
  await view.type(text);
  await Bun.sleep(40);
  await view.evaluate(`(() => {
    const ta = document.querySelector(${JSON.stringify(selector)});
    if (!ta) throw new Error("textarea missing: " + ${JSON.stringify(selector)});
    const ev = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
    ta.dispatchEvent(ev);
  })()`);
}

async function capturePng(
  view: InstanceType<typeof Bun.WebView>,
  filePath: string,
): Promise<Uint8Array> {
  const blob = await view.screenshot();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await Bun.write(filePath, bytes);
  return bytes;
}

async function writeDiffPng(
  pngA: Uint8Array,
  pngB: Uint8Array,
  diffPath: string,
  region?: PixelRect,
) {
  const result = diffPngBytes(pngA, pngB, { threshold: 0.1, region, generateDiffImage: true });
  if (result.diffImage !== null) {
    await Bun.write(diffPath, encodePng(result.diffImage));
  }
  return result;
}

async function assertMobilePortraitNoOverflow(
  url: string,
  welcomeNeedle: string,
  shotPath: string,
) {
  const consoleErrors: string[] = [];
  await using view = new Bun.WebView({
    width: 393,
    height: 852,
    console(type, ...args) {
      if (type === "error") consoleErrors.push(args.join(" "));
    },
  });
  await view.navigate(url);
  await waitForText(view, welcomeNeedle);
  await Bun.sleep(180);
  const overflow = Number(
    await view.evaluate("document.documentElement.scrollWidth - window.innerWidth"),
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await capturePng(view, shotPath);
  expect(consoleErrors).toEqual([]);
}

describe("5 Diverse Agentic Clones — Multi-Journey E2E + Real PNG Pixel Diffing", () => {
  test("1. Cursor Agent Workbench: agent build, tabbed workbench pixel-diff, elicitation form gate, permission+queue, live SSE, theme pixel-diff & mobile", async () => {
    const consoleErrors: string[] = [];
    await using view = new Bun.WebView({
      width: 1280,
      height: 820,
      console(type, ...args) {
        if (type === "error") consoleErrors.push(args.join(" "));
      },
    });
    await view.navigate(
      `${servers.cursor.url.origin}/?simUrl=${encodeURIComponent(simServer.responsesUrl)}`,
    );
    await waitForText(view, "Run agent build");
    await Bun.sleep(180);

    const welcomeA = await capturePng(view, "/tmp/clone-cursor-1-welcome.png");
    await Bun.sleep(80);
    const welcomeB = await capturePng(view, "/tmp/clone-cursor-1-welcome-check.png");
    const stable = diffPngBytes(welcomeA, welcomeB);
    expect(stable.mismatchRatio).toBeLessThan(0.005);

    const obsidianCoverage = measureHexColorCoverage(decodePng(welcomeA), "#0D0E11");
    expect(obsidianCoverage).toBeGreaterThan(0.3);

    // Switch from auto-selected Simulator SSE to Claude 4 Agent for ACP journeys (we test live SSE below)
    await clickExactText(view, "Simulator SSE");
    await clickExactText(view, "Claude 4 Agent");

    // Journey 2: Full agentic build -> auto-opens Diffs tab -> switch Terminal & Plan tabs with region pixel-diff
    await clickExactText(view, "Run agent build");
    await waitForText(view, "reducer.ts");
    await waitForText(view, "store.ts");
    await Bun.sleep(220);
    const diffsPng = await capturePng(view, "/tmp/clone-cursor-2-diffs.png");

    await clickMatchingText(view, "Terminal");
    await waitForText(view, "bun test packages/core");
    await Bun.sleep(150);
    const terminalPng = await capturePng(view, "/tmp/clone-cursor-3-terminal.png");

    const img = decodePng(diffsPng);
    const scale = img.width / 1280;
    const rightTabDiff = await writeDiffPng(diffsPng, terminalPng, "/tmp/diff-cursor-tabs.png", {
      x: Math.round(900 * scale),
      y: Math.round(40 * scale),
      width: Math.round(380 * scale),
      height: Math.round(760 * scale),
    });
    const leftRailDiff = diffPngBytes(diffsPng, terminalPng, {
      region: { x: 0, y: 0, width: Math.round(230 * scale), height: img.height },
    });
    expect(rightTabDiff.mismatchRatio).toBeGreaterThan(0.02);
    expect(leftRailDiff.mismatchRatio).toBeLessThan(0.01);

    await clickMatchingText(view, "Plan");
    await waitForText(view, "Static Analyzer Subagent");
    await Bun.sleep(120);
    await capturePng(view, "/tmp/clone-cursor-4-plan.png");

    // Journey 3: Elicitation form gate
    await submitTextarea(view, "elicitation form");
    await waitForText(view, "Select target environment");
    await clickExactText(view, "Submit");
    await waitForText(view, "Elicitation completed");

    // Journey 4: Permission gate + Queue + Auto-drain
    await submitTextarea(view, "permission gate");
    await waitForText(view, "Allow once");
    await submitTextarea(view, "queued follow-up");
    await waitForText(view, "QUEUED (1)");
    await clickExactText(view, "Allow once");
    await waitForText(view, "queued follow-up");
    await Bun.sleep(250);

    // Journey 5: Live Bun.serve SSE streaming
    await clickExactText(view, "Claude 4 Agent");
    await clickExactText(view, "Simulator SSE");
    await submitTextarea(view, "/sim preset=smooth paragraphs=2");
    await waitForText(view, "Lorem ipsum", 10000);
    await Bun.sleep(250);

    // Journey 6: Dark -> Light theme toggle pixel-diff
    const darkPng = await capturePng(view, "/tmp/clone-cursor-5-dark.png");
    await clickExactText(view, "◐");
    await Bun.sleep(200);
    const lightPng = await capturePng(view, "/tmp/clone-cursor-6-light.png");
    const themeDiff = await writeDiffPng(darkPng, lightPng, "/tmp/diff-cursor-theme.png");
    expect(themeDiff.mismatchRatio).toBeGreaterThan(0.6);
    expect(consoleErrors).toEqual([]);

    await assertMobilePortraitNoOverflow(
      servers.cursor.url.origin,
      "Run agent build",
      "/tmp/clone-cursor-mobile.png",
    );
  }, 30000);

  test("2. Perplexity Answer Engine: zero-bubble article turn, 4 citations, Answer/Steps/Sources tab pixel-diff, related follow-up, edit+fork & mobile", async () => {
    const consoleErrors: string[] = [];
    await using view = new Bun.WebView({
      width: 1280,
      height: 820,
      console(type, ...args) {
        if (type === "error") consoleErrors.push(args.join(" "));
      },
    });
    await view.navigate(servers.perplexity.url.origin);
    await waitForText(view, "Where knowledge begins");
    await Bun.sleep(180);

    const welcomePng = await capturePng(view, "/tmp/clone-perplexity-1-welcome.png");
    const ivoryCoverage = measureHexColorCoverage(decodePng(welcomePng), "#FCFCF9");
    expect(ivoryCoverage).toBeGreaterThan(0.4);

    // Journey 2: Research query -> 4 citation cards -> Answer vs Steps vs Sources pixel-diff
    await clickExactText(view, "Research WASM markdown");
    await waitForText(view, "Pierre Words");
    await waitForText(view, "Sources (4)");
    await Bun.sleep(250);
    const answerPng = await capturePng(view, "/tmp/clone-perplexity-2-answer.png");

    await clickExactText(view, "Steps (2)");
    await waitForText(view, "web_search: streaming markdown");
    await Bun.sleep(150);
    const stepsPng = await capturePng(view, "/tmp/clone-perplexity-3-steps.png");

    const img = decodePng(answerPng);
    const scale = img.width / 1280;
    const articleDiff = await writeDiffPng(answerPng, stepsPng, "/tmp/diff-perplexity-tabs.png", {
      x: Math.round(240 * scale),
      y: Math.round(40 * scale),
      width: Math.round(1000 * scale),
      height: Math.round(680 * scale),
    });
    const railDiff = diffPngBytes(answerPng, stepsPng, {
      region: { x: 0, y: 0, width: Math.round(220 * scale), height: img.height },
    });
    expect(articleDiff.mismatchRatio).toBeGreaterThan(0.03);
    expect(railDiff.mismatchRatio).toBeLessThan(0.01);

    await clickExactText(view, "Sources (4)");
    await waitForText(view, "https://diffs.com/words");
    await Bun.sleep(120);
    await capturePng(view, "/tmp/clone-perplexity-4-sources.png");

    // Journey 3: Back to Answer -> Related follow-up -> Inline Edit & Fork (2/2)
    await clickExactText(view, "Answer");
    await clickExactText(view, "Compare native md4c performance");
    await waitForText(view, "Here is a crisp breakdown for Compare native md4c performance");
    await Bun.sleep(450);

    await clickExactText(view, "Edit");
    await Bun.sleep(80);
    await clickExactText(view, "Save & Submit");
    await waitForText(view, "2/2");
    await Bun.sleep(200);
    await capturePng(view, "/tmp/clone-perplexity-5-branch.png");

    expect(consoleErrors).toEqual([]);

    await assertMobilePortraitNoOverflow(
      servers.perplexity.url.origin,
      "Where knowledge begins",
      "/tmp/clone-perplexity-mobile.png",
    );
  }, 30000);

  test("3. Slack AI Threaded Workspace: 4-col aubergine rail palette audit, anchored SideChat thread reply pixel-diff, new channel & mobile", async () => {
    const consoleErrors: string[] = [];
    await using view = new Bun.WebView({
      width: 1280,
      height: 820,
      console(type, ...args) {
        if (type === "error") consoleErrors.push(args.join(" "));
      },
    });
    await view.navigate(servers.slack.url.origin);
    await waitForText(view, "Chat Workspace");
    await Bun.sleep(180);

    const welcomePng = await capturePng(view, "/tmp/clone-slack-1-welcome.png");
    const img = decodePng(welcomePng);
    const scale = img.width / 1280;
    const aubergineCoverage = measureHexColorCoverage(img, "#3F0E40", {
      region: { x: 0, y: 0, width: Math.round(54 * scale), height: img.height },
    });
    expect(aubergineCoverage).toBeGreaterThan(0.5);

    // Journey 2: Post channel message -> open anchored SideChat Thread pane -> reply in thread -> pixel-diff
    await submitTextarea(view, "summarize core invariants");
    await waitForText(view, "Reply in thread");
    await Bun.sleep(220);
    const beforeThreadPng = await capturePng(view, "/tmp/clone-slack-2-channel.png");

    await clickExactText(view, "Reply in thread");
    await waitForText(view, "Reply in this side thread");
    await Bun.sleep(120);

    await submitTextarea(
      view,
      "follow up inside anchored thread",
      'textarea[placeholder="Reply in thread…"]',
    );
    await waitForText(view, "follow up inside anchored thread");
    await waitForText(view, "selectActiveBranch");
    await Bun.sleep(300);
    const afterThreadPng = await capturePng(view, "/tmp/clone-slack-3-thread.png");

    const threadPaneDiff = await writeDiffPng(
      beforeThreadPng,
      afterThreadPng,
      "/tmp/diff-slack-thread.png",
      {
        x: Math.round(920 * scale),
        y: Math.round(40 * scale),
        width: Math.round(355 * scale),
        height: Math.round(760 * scale),
      },
    );
    const farLeftRailDiff = diffPngBytes(beforeThreadPng, afterThreadPng, {
      region: { x: 0, y: 0, width: Math.round(54 * scale), height: img.height },
    });
    expect(threadPaneDiff.mismatchRatio).toBeGreaterThan(0.08);
    expect(farLeftRailDiff.mismatchRatio).toBeLessThan(0.01);

    // Journey 3: Create new channel + theme toggle
    await clickExactText(view, "+ New Channel");
    await waitForText(view, "#channel-");
    expect(consoleErrors).toEqual([]);

    await assertMobilePortraitNoOverflow(
      servers.slack.url.origin,
      "Welcome to #agent-general",
      "/tmp/clone-slack-mobile.png",
    );
  }, 30000);

  test("4. Codex Async Inbox: Swiss monochrome palette, concurrent parallel multi-thread runs, cross-thread approval inbox + Approve pixel-diff & mobile", async () => {
    const consoleErrors: string[] = [];
    await using view = new Bun.WebView({
      width: 1280,
      height: 820,
      console(type, ...args) {
        if (type === "error") consoleErrors.push(args.join(" "));
      },
    });
    await view.navigate(servers.codex.url.origin);
    await waitForText(view, "CODEX INBOX");
    await Bun.sleep(180);

    const beforePng = await capturePng(view, "/tmp/clone-codex-1-welcome.png");
    const swissCoverage = measureHexColorCoverage(decodePng(beforePng), "#FAFAFA");
    expect(swissCoverage).toBeGreaterThan(0.3);

    // Journey 2: Trigger concurrent parallel runs across 2 threads -> cross-thread Approval Inbox -> Approve from banner
    await clickExactText(view, "Run Parallel Tasks");
    await waitForText(view, "Run git status & apply patch?");
    await waitForText(view, "Async Task Run");
    await Bun.sleep(300);
    const parallelPng = await capturePng(view, "/tmp/clone-codex-2-parallel.png");

    const parallelDiff = await writeDiffPng(beforePng, parallelPng, "/tmp/diff-codex-parallel.png");
    expect(parallelDiff.mismatchRatio).toBeGreaterThan(0.02);

    // Filter inbox by Approval bucket, then approve directly from global banner
    await clickExactText(view, "Approval");
    await Bun.sleep(100);
    await clickExactText(view, "Approve");
    await Bun.sleep(350);

    await clickExactText(view, "All");
    await clickExactText(view, "Verify ACP permission barrier");
    await waitForText(view, "Permission resolved with");
    await Bun.sleep(150);
    await capturePng(view, "/tmp/clone-codex-3-resolved.png");

    expect(consoleErrors).toEqual([]);

    await assertMobilePortraitNoOverflow(
      servers.codex.url.origin,
      "CODEX INBOX",
      "/tmp/clone-codex-mobile.png",
    );
  }, 30000);

  test("5. Arena Spotlight: midnight-violet palette, side-by-side A/B DAG sibling compare + Pick Winner pixel-diff, Cmd+K palette pixel-diff, mobile & Hermes iOS bundle", async () => {
    const consoleErrors: string[] = [];
    await using view = new Bun.WebView({
      width: 1280,
      height: 820,
      console(type, ...args) {
        if (type === "error") consoleErrors.push(args.join(" "));
      },
    });
    await view.navigate(servers.arena.url.origin);
    await waitForText(view, "Compare models side by side");
    await Bun.sleep(180);

    const welcomePng = await capturePng(view, "/tmp/clone-arena-1-welcome.png");
    const midnightCoverage = measureHexColorCoverage(decodePng(welcomePng), "#0B0A10");
    expect(midnightCoverage).toBeGreaterThan(0.35);

    // Journey 2: Single model answer -> Compare vs Model B -> Side-by-side Arena grid + Pick Winner + pixel-diff
    await clickExactText(view, "Compare markdown engines");
    await waitForText(view, "Compare vs Model B");
    await Bun.sleep(250);
    const singlePng = await capturePng(view, "/tmp/clone-arena-2-single.png");

    await clickExactText(view, "Compare vs Model B");
    await waitForText(view, "Response B");
    await waitForText(view, "Pick Winner");
    await Bun.sleep(300);
    const comparePng = await capturePng(view, "/tmp/clone-arena-3-compare.png");

    const compareDiff = await writeDiffPng(singlePng, comparePng, "/tmp/diff-arena-compare.png");
    expect(compareDiff.mismatchRatio).toBeGreaterThan(0.04);

    await clickExactText(view, "Pick Winner");
    await waitForText(view, "Winner ✓");
    await Bun.sleep(120);

    // Journey 3: Spotlight Cmd+K palette modal + pixel-diff
    await clickExactText(view, "Switch");
    await waitForText(view, "+ New Battle");
    await Bun.sleep(150);
    const palettePng = await capturePng(view, "/tmp/clone-arena-4-palette.png");
    const paletteDiff = await writeDiffPng(comparePng, palettePng, "/tmp/diff-arena-palette.png");
    expect(paletteDiff.mismatchRatio).toBeGreaterThan(0.04);

    expect(consoleErrors).toEqual([]);

    await assertMobilePortraitNoOverflow(
      servers.arena.url.origin,
      "Compare models side by side",
      "/tmp/clone-arena-mobile.png",
    );

    // Journey 4: Real Hermes native iOS .hbc bundle integrity on arena-spotlight
    const exportDir = "/tmp/arena-ios-export";
    const proc = Bun.spawn(
      ["bunx", "expo", "export", "--platform", "ios", "--output-dir", exportDir],
      {
        cwd: path.join(EXAMPLES_ROOT, "arena-spotlight"),
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const exitCode = await proc.exited;
    expect(exitCode).toBe(0);

    const glob = new Bun.Glob("_expo/static/js/ios/*.hbc");
    const hbcFiles = Array.from(glob.scanSync({ cwd: exportDir }));
    expect(hbcFiles.length).toBeGreaterThan(0);
    const hbcText = Buffer.from(
      await Bun.file(path.join(exportDir, hbcFiles[0]!)).arrayBuffer(),
    ).toString("latin1");
    expect(hbcText).toContain("EnrichedMarkdownText");
    expect(hbcText).not.toContain("createHighlightsPlugin");
    expect(hbcText).not.toContain("pierreDark");
  }, 45000);
});
