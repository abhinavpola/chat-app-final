import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";
import {
  startSimulatorServer,
  type StartedSimulatorServer,
} from "../tools/llm-simulator/src/simulator-server.ts";

const DIST_DIR = path.resolve(import.meta.dirname, "../apps/app/dist");

let appServer: ReturnType<typeof Bun.serve>;
let simServer: StartedSimulatorServer;

beforeAll(() => {
  simServer = startSimulatorServer({
    port: 0,
    defaults: { ttftMs: 10, tokensPerSec: 220 },
  });

  appServer = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
      const file = Bun.file(path.join(DIST_DIR, rel));
      if (await file.exists()) {
        return new Response(file);
      }
      return new Response(Bun.file(path.join(DIST_DIR, "index.html")));
    },
  });
});

afterAll(() => {
  simServer.stop();
  void appServer.stop(true);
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
    await Bun.sleep(60);
  }
  const last = String(await view.evaluate("document.body ? document.body.innerText : ''"));
  throw new Error(`Timed out waiting for text "${needle}". Page text:\n${last.slice(0, 800)}`);
}

async function submitComposer(
  view: InstanceType<typeof Bun.WebView>,
  message: string,
  method: "enter" | "click" = "enter",
): Promise<void> {
  await view.click("textarea");
  await view.type(message);
  await Bun.sleep(40);
  if (method === "enter") {
    const prevented = await view.evaluate(`(() => {
      const ta = document.querySelector("textarea");
      if (!ta) throw new Error("textarea not found");
      const ev = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
      ta.dispatchEvent(ev);
      return ev.defaultPrevented;
    })()`);
    expect(prevented).toBe(true);
  } else {
    await view.evaluate(`(() => {
      const nodes = [...document.querySelectorAll("div, span")];
      const btn = nodes.find((el) => {
        const t = el.textContent?.trim();
        return t === "Send" || t === "Queue";
      });
      if (!btn) throw new Error("Send/Queue button not found");
      btn.click();
    })()`);
  }
}

describe("End-to-end Workbench UI (Bun.WebView + Bun.serve LLM Simulator)", () => {
  test("renders live app, executes Diffs panel, Permission gate + queue barrier, live HTTP SSE simulator streaming, and zero scroll-fight", async () => {
    const consoleErrors: string[] = [];
    await using view = new Bun.WebView({
      width: 1280,
      height: 820,
      console(type, ...args) {
        if (type === "error") consoleErrors.push(args.join(" "));
      },
    });

    const appUrl = `http://127.0.0.1:${appServer.port}/?simUrl=${encodeURIComponent(simServer.responsesUrl)}`;
    await view.navigate(appUrl);
    await waitForText(view, "How can I help you today?");

    const welcomeShot = await view.screenshot();
    await Bun.write("/tmp/chat-e2e-welcome.png", welcomeShot);

    // 1. Showcase diff -> ACP v2 git_patch tool card + auto-opened Diffs right panel
    await submitComposer(view, "show me a diff");
    await waitForText(view, "Edit packages/core/src/reducer.ts");
    await waitForText(view, "Pure deterministic state transition");

    const diffShot = await view.screenshot();
    await Bun.write("/tmp/chat-e2e-diffs.png", diffShot);

    // 2. Showcase permission gate + queued follow-up barrier
    await submitComposer(view, "test permission gate");
    await waitForText(view, "PERMISSION REQUIRED");

    // Enqueue a follow-up via the Queue button while the gate is blocking
    await submitComposer(view, "queued follow-up message", "click");
    await waitForText(view, "QUEUED (1)");

    // Approve the permission gate -> follow-up must drain automatically
    await view.evaluate(`(() => {
        const nodes = [...document.querySelectorAll('div, span')];
        const btn = nodes.find((el) => el.textContent?.trim() === 'Allow once');
        if (!btn) throw new Error('Allow once button not found');
        btn.click();
      })()`);
    await waitForText(view, "Permission resolved with allow_once");
    await waitForText(view, "Received: queued follow-up message");

    // 3. Switch to real HTTP SSE Simulator adapter via the composer adapter picker popover
    await view.evaluate(`(() => {
        const nodes = [...document.querySelectorAll('div, span')];
        const trigger = nodes.find((el) => el.textContent?.trim() === 'Showcase');
        if (!trigger) throw new Error('Adapter picker trigger not found');
        trigger.click();
      })()`);
    await Bun.sleep(80);
    await view.evaluate(`(() => {
        const nodes = [...document.querySelectorAll('div, span')];
        const option = nodes.find((el) => el.textContent?.trim() === 'Simulator');
        if (!option) throw new Error('Simulator adapter option not found');
        option.click();
      })()`);
    await Bun.sleep(100);

    await submitComposer(view, "/sim preset=tools ttft=10 tps=260 paragraphs=2");
    await waitForText(view, "Simulated Response (tools)");
    await waitForText(view, "Simulated Spec Reference");

    const simShot = await view.screenshot();
    await Bun.write("/tmp/chat-e2e-simulator.png", simShot);

    // 4. Stuttering long stream: scroll UP mid-stream and verify zero scroll-fight + responsive typing
    await submitComposer(
      view,
      "/sim preset=stutter ttft=10 tps=60 stutter=0.25 stuttermin=20 stuttermax=60 paragraphs=14",
    );
    await waitForText(view, "Simulated Response (stutter)");

    // Find the scrollable thread container, scroll up 260px mid-stream, and check it stays pinned
    const scrollCheck = (await view.evaluate(`(async () => {
        const scrollables = [...document.querySelectorAll('*')].filter(
          (el) => el.scrollHeight > el.clientHeight + 120 && getComputedStyle(el).overflowY !== 'visible'
        );
        const scroller = scrollables.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
        if (!scroller) return { found: false };
        const beforeMax = scroller.scrollHeight;
        const targetTop = Math.max(0, scroller.scrollTop - 260);
        scroller.scrollTop = targetTop;
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        const pinnedTop = scroller.scrollTop;
        await new Promise((r) => setTimeout(r, 450));
        return {
          found: true,
          beforeMax,
          afterMax: scroller.scrollHeight,
          pinnedTop,
          afterTop: scroller.scrollTop,
          drift: Math.abs(scroller.scrollTop - pinnedTop),
        };
      })()`)) as {
      found: boolean;
      beforeMax?: number;
      afterMax?: number;
      pinnedTop?: number;
      afterTop?: number;
      drift?: number;
    };

    expect(scrollCheck.found).toBe(true);
    expect(scrollCheck.drift ?? 999).toBeLessThanOrEqual(2);

    // Verify composer remains responsive while streaming
    await view.click("textarea");
    await view.type("typing while streaming");
    const draftVal = String(await view.evaluate("document.querySelector('textarea')?.value ?? ''"));
    expect(draftVal).toContain("typing while streaming");

    expect(consoleErrors).toEqual([]);
  }, 30000);
});
