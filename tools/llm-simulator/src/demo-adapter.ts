import type { AdapterEvent, AdapterRunRequest, ChatAdapter } from "@chat/core/contracts";
import type { GateId, GateResolution, ThreadId } from "@chat/core/types";
export { createExampleStore, resolveSimulatorUrl, type SeedThreadSpec } from "./example-store.ts";

const DEMO_PATCH = `--- a/packages/core/src/reducer.ts
+++ b/packages/core/src/reducer.ts
@@ -42,4 +42,5 @@
 export function reduce(state: AppState, event: AppEvent): ReduceResult {
+  // Pure deterministic state transition verified by tla-ts + DST
   switch (event.type) {
     case "THREAD_CREATE":
`;

const DEMO_STORE_PATCH = `--- a/packages/core/src/store.ts
+++ b/packages/core/src/store.ts
@@ -112,4 +112,6 @@
   dispatch(event: AppEvent): void {
+    // Coalesce bursty streaming deltas while keeping user actions sync
     const result = reduce(this.state, event);
     this.state = result.state;
`;

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function createDemoAdapter(id = "demo", name = "Demo"): ChatAdapter {
  const pendingGates = new Map<GateId, (resolution: GateResolution) => void>();

  return {
    id,
    name,
    kind: "acp",

    async *run(request: AdapterRunRequest): AsyncIterable<AdapterEvent> {
      const last = request.messages[request.messages.length - 1];
      const promptText =
        last !== undefined
          ? last.itemOrder
              .map((itemId) => last.items[itemId])
              .filter((i): i is Extract<typeof i, { kind: "text" }> => i?.kind === "text")
              .map((i) => i.text)
              .join("\n")
          : "";
      const lower = promptText.toLowerCase();

      yield {
        type: "item_upsert",
        upsert: {
          kind: "reasoning",
          id: "rs_demo",
          mode: "append",
          text: "Reviewing conversation context, active branch invariants, and tool availability…",
          status: "streaming",
        },
      };
      await delay(90, request.signal);
      if (request.signal.aborted) return;

      yield {
        type: "item_upsert",
        upsert: {
          kind: "reasoning",
          id: "rs_demo",
          mode: "append",
          status: "completed",
          summary: "Thought for 1s",
        },
      };

      if (/\b(elicit|elicitation|form)\b/.test(lower)) {
        const gateId = `demo_elicit_${request.runId}`;
        yield {
          type: "gate_open",
          gate: {
            kind: "elicitation",
            id: gateId,
            sessionId: id,
            mode: "form",
            message: "Select target environment and branch before running deploy checks:",
            url: null,
            schema: {
              type: "object",
              properties: {
                environment: { type: "string", title: "Environment", default: "staging" },
                branch: { type: "string", title: "Branch", default: "main" },
              },
            },
          },
        };

        const resolution = await new Promise<GateResolution>((resolve) => {
          const onAbort = () => {
            pendingGates.delete(gateId);
            resolve({ kind: "elicitation", action: "cancel" });
          };
          request.signal.addEventListener("abort", onAbort, { once: true });
          pendingGates.set(gateId, (res) => {
            request.signal.removeEventListener("abort", onAbort);
            pendingGates.delete(gateId);
            resolve(res);
          });
        });

        if (request.signal.aborted) return;
        const summary =
          resolution.kind === "elicitation" && resolution.action === "accept"
            ? JSON.stringify(resolution.content ?? {})
            : resolution.kind === "elicitation"
              ? resolution.action
              : "cancelled";
        yield {
          type: "item_upsert",
          upsert: {
            kind: "text",
            id: "msg_demo",
            mode: "append",
            text: `Elicitation completed with \`${summary}\`. Continuing deployment verification.`,
          },
        };
        yield { type: "usage", usedTokens: 320, contextSize: 200000, costUsd: 0.0009 };
        yield { type: "complete", stopReason: "end_turn" };
        return;
      }

      if (lower.includes("gate") || lower.includes("permission") || lower.includes("approval")) {
        const gateId = `demo_gate_${request.runId}`;
        yield {
          type: "gate_open",
          gate: {
            kind: "permission",
            id: gateId,
            sessionId: id,
            title: "Run git status & apply patch?",
            description:
              "Interactive ACP v2 approval barrier. Queued follow-ups drain after approval.",
            options: [
              { id: "allow_once", label: "Allow once", kind: "allow_once" },
              { id: "reject_once", label: "Reject", kind: "reject_once" },
            ],
            background: false,
          },
        };

        const resolution = await new Promise<GateResolution>((resolve) => {
          const onAbort = () => {
            pendingGates.delete(gateId);
            resolve({ kind: "permission", outcome: "cancelled" });
          };
          request.signal.addEventListener("abort", onAbort, { once: true });
          pendingGates.set(gateId, (res) => {
            request.signal.removeEventListener("abort", onAbort);
            pendingGates.delete(gateId);
            resolve(res);
          });
        });

        if (request.signal.aborted) return;
        const label =
          resolution.kind === "permission" && resolution.outcome === "selected"
            ? resolution.optionId
            : "cancelled";
        yield {
          type: "item_upsert",
          upsert: {
            kind: "text",
            id: "msg_demo",
            mode: "append",
            text: `Permission resolved with \`${label}\`. Any queued follow-up messages will now drain automatically.`,
          },
        };
        yield { type: "complete", stopReason: "end_turn" };
        return;
      }

      if (lower.includes("agent") || lower.includes("terminal") || lower.includes("build")) {
        yield {
          type: "item_upsert",
          upsert: {
            kind: "plan",
            id: "plan_agent",
            format: "items",
            entries: [
              {
                id: "1",
                content: "Audit state reducer & store selectors",
                status: "completed",
                priority: "high",
              },
              {
                id: "2",
                content: "Run test suite in workspace terminal",
                status: "in_progress",
                priority: "high",
              },
              {
                id: "3",
                content: "Synthesize multi-file patch diff",
                status: "pending",
                priority: "medium",
              },
            ],
          },
        };
        yield {
          type: "item_upsert",
          upsert: {
            kind: "subagent",
            id: "sub_audit",
            sessionId: "sub_session_01",
            title: "Static Analyzer Subagent",
            state: "running",
            cancellable: true,
          },
        };
        yield {
          type: "item_upsert",
          upsert: {
            kind: "terminal",
            id: "term_test",
            command: "bun test packages/core",
            outputDelta: "$ bun test packages/core\n",
            cancellable: true,
          },
        };
        await delay(70, request.signal);
        if (request.signal.aborted) return;
        yield {
          type: "item_upsert",
          upsert: {
            kind: "terminal",
            id: "term_test",
            outputDelta:
              "(pass) 200 adversarial DST runs x 250 events [81ms]\n(pass) tla-ts invariants: 1281 states, 0 errors\n",
            exitCode: 0,
            cancellable: false,
          },
        };
        yield {
          type: "item_upsert",
          upsert: {
            kind: "subagent",
            id: "sub_audit",
            sessionId: "sub_session_01",
            state: "idle",
            cancellable: false,
          },
        };
        yield {
          type: "item_upsert",
          upsert: {
            kind: "plan",
            id: "plan_agent",
            format: "items",
            entries: [
              {
                id: "1",
                content: "Audit state reducer & store selectors",
                status: "completed",
                priority: "high",
              },
              {
                id: "2",
                content: "Run test suite in workspace terminal",
                status: "completed",
                priority: "high",
              },
              {
                id: "3",
                content: "Synthesize multi-file patch diff",
                status: "completed",
                priority: "medium",
              },
            ],
          },
        };
        yield {
          type: "item_upsert",
          upsert: {
            kind: "tool_call",
            id: "tc_multi_diff",
            title: "Apply 2-file core patch (reducer.ts, store.ts)",
            toolKind: "edit",
            status: "completed",
            locations: ["packages/core/src/reducer.ts:42", "packages/core/src/store.ts:112"],
            replaceContent: [
              {
                type: "diff",
                diff: {
                  path: "packages/core/src/reducer.ts",
                  operation: "modify",
                  patch: DEMO_PATCH,
                },
              },
              {
                type: "diff",
                diff: {
                  path: "packages/core/src/store.ts",
                  operation: "modify",
                  patch: DEMO_STORE_PATCH,
                },
              },
            ],
          },
        };
        yield { type: "panel_open", panelId: "diffs", payload: { toolCallId: "tc_multi_diff" } };
      }

      if (
        lower.includes("research") ||
        lower.includes("search") ||
        lower.includes("cite") ||
        lower.includes("perplexity")
      ) {
        yield {
          type: "item_upsert",
          upsert: {
            kind: "tool_call",
            id: "tc_search_1",
            title: "web_search: streaming markdown WASM SIMD vs md4c benchmarks",
            toolKind: "search",
            status: "completed",
            outputReplace: "Found 4 primary engineering sources.",
          },
        };
        const sources = [
          {
            id: "cit_1",
            title: "Pierre Words — WAT SIMD Markdown",
            url: "https://diffs.com/words",
            snippet: "449 MiB/s incremental WASM streaming parser with unfinished-syntax repair.",
          },
          {
            id: "cit_2",
            title: "Software Mansion — Enriched Markdown",
            url: "https://docs.swmansion.com/react-native-enriched-markdown",
            snippet: "Native C md4c rendering on iOS UIKit and Android Fabric without WebViews.",
          },
          {
            id: "cit_3",
            title: "Agent Client Protocol v2 Spec",
            url: "https://agentclientprotocol.com/v2",
            snippet:
              "Standardized bidirectional JSON-RPC protocol for coding agents, diffs, and gates.",
          },
          {
            id: "cit_4",
            title: "TLA+ Formal Verification for UI State",
            url: "https://lamport.azurewebsites.net/tla/tla.html",
            snippet: "Exhaustive state-space checking for concurrency, queues, and cancellation.",
          },
        ];
        for (const src of sources) {
          yield {
            type: "item_upsert",
            upsert: { kind: "citation", ...src },
          };
        }
      }

      if (lower.includes("diff") || lower.includes("patch") || lower.includes("review")) {
        yield {
          type: "item_upsert",
          upsert: {
            kind: "plan",
            id: "plan_demo",
            format: "items",
            entries: [
              {
                id: "1",
                content: "Inspect reducer state machine",
                status: "completed",
                priority: "high",
              },
              {
                id: "2",
                content: "Generate ACP v2 git_patch diff",
                status: "completed",
                priority: "high",
              },
            ],
          },
        };
        yield {
          type: "item_upsert",
          upsert: {
            kind: "tool_call",
            id: "tc_demo_diff",
            title: "Edit packages/core/src/reducer.ts",
            toolKind: "edit",
            status: "completed",
            locations: ["packages/core/src/reducer.ts:42"],
            replaceContent: [
              {
                type: "diff",
                diff: {
                  path: "packages/core/src/reducer.ts",
                  operation: "modify",
                  patch: DEMO_PATCH,
                },
              },
            ],
          },
        };
        yield { type: "panel_open", panelId: "diffs", payload: { toolCallId: "tc_demo_diff" } };
      }

      const modelTag = name.length > 0 && name !== "Demo" ? ` (${name})` : "";
      const chunks = lower.includes("stress")
        ? Array.from(
            { length: 70 },
            (_, i) =>
              `Block ${i + 1}: high-rate streaming prose to verify zero scroll-fight and responsive typing. `,
          )
        : lower.includes("slow") || lower.includes("async") || lower.includes("concurrent")
          ? [
              `### Async Task Run${modelTag}\n\n`,
              `Executing background job for **${promptText}** across isolated worker context.\n\n`,
              "- Verified workspace invariants and lockfile integrity\n",
              "- Streamed incremental telemetry without blocking sibling threads\n",
              "- Ready for final patch review\n",
            ]
          : [
              `### Summary${modelTag}\n\nHere is a crisp breakdown for **${promptText || "your request"}**:\n\n`,
              "| Layer | Engine | Complexity |\n|---|---|---|\n| Core State | `@chat/core` DAG + TLA+ | O(1) dispatch |\n| Web Markdown | `@pierre/words` WAT SIMD | Incremental DOM |\n| Native Mobile | `md4c` C Fabric | Native text |\n\n",
              "```ts\nexport function selectActiveBranch(thread: Thread) {\n  return getActivePath(thread).map((node) => node.id);\n}\n```\n\n",
              "Try editing this prompt to fork a branch (`< 1 / 2 >`), sending `review diff`, or testing `permission gate`.",
            ];

      const stepMs = lower.includes("stress")
        ? 14
        : lower.includes("slow") || lower.includes("async") || lower.includes("concurrent")
          ? 90
          : 26;
      for (const chunk of chunks) {
        if (request.signal.aborted) return;
        yield {
          type: "item_upsert",
          upsert: { kind: "text", id: "msg_demo", mode: "append", text: chunk },
        };
        await delay(stepMs, request.signal);
      }

      yield { type: "usage", usedTokens: 418, contextSize: 200000, costUsd: 0.0012 };
      yield { type: "complete", stopReason: "end_turn" };
    },

    async answerGate(_threadId: ThreadId, gateId: GateId, resolution: GateResolution) {
      pendingGates.get(gateId)?.(resolution);
    },
  };
}
