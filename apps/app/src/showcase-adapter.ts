import type { AdapterEvent, AdapterRunRequest, ChatAdapter } from "@chat/core/contracts";
import type { GateId, GateResolution, ThreadId } from "@chat/core/types";

const DEMO_PATCH = `--- a/packages/core/src/reducer.ts
+++ b/packages/core/src/reducer.ts
@@ -42,4 +42,5 @@
 export function reduce(state: AppState, event: AppEvent): ReduceResult {
+  // Pure deterministic state transition verified by tla-ts + DST
   switch (event.type) {
     case "THREAD_CREATE":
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

export function createShowcaseAdapter(): ChatAdapter {
  const pendingGates = new Map<GateId, (resolution: GateResolution) => void>();

  return {
    id: "showcase",
    name: "Showcase",
    kind: "acp",

    async *run(request: AdapterRunRequest): AsyncIterable<AdapterEvent> {
      const last = request.messages[request.messages.length - 1];
      const promptText =
        last !== undefined
          ? last.itemOrder
              .map((id) => last.items[id])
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
          text: "Analyzing prompt and selecting deterministic showcase steps…",
          status: "streaming",
        },
      };
      await delay(140, request.signal);
      if (request.signal.aborted) return;

      yield {
        type: "item_upsert",
        upsert: {
          kind: "reasoning",
          id: "rs_demo",
          mode: "append",
          status: "completed",
          summary: "Planned response",
        },
      };

      if (lower.includes("gate") || lower.includes("permission")) {
        const gateId = `demo_gate_${request.runId}`;
        yield {
          type: "gate_open",
          gate: {
            kind: "permission",
            id: gateId,
            sessionId: "showcase",
            title: "Run git status & apply patch?",
            description: "Interactive ACP v2 permission gate demo. Queued follow-ups wait here.",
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
            text: `Permission resolved with \`${label}\`. Any queued messages will now drain automatically.`,
          },
        };
        yield { type: "complete", stopReason: "end_turn" };
        return;
      }

      if (lower.includes("diff") || lower.includes("code") || lower.includes("patch")) {
        yield {
          type: "item_upsert",
          upsert: {
            kind: "plan",
            id: "plan_demo",
            format: "items",
            entries: [
              {
                id: "1",
                content: "Inspect reducer invariants",
                status: "completed",
                priority: "high",
              },
              {
                id: "2",
                content: "Produce ACP v2 git_patch diff",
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

      const chunks = lower.includes("stress")
        ? Array.from(
            { length: 90 },
            (_, i) =>
              `Token block ${i + 1}: scroll up mid-stream to verify zero scroll-fight and responsive typing. `,
          )
        : [
            `Received: **${promptText || "Hello"}**\n\n`,
            "Try these built-in showcase prompts:\n",
            "- Type `diff` to emit an ACP v2 `git_patch` tool call and open the right-side **Diffs** panel\n",
            "- Type `permission` to test an interactive **permission gate** + message queue barrier\n",
            "- Type `stress` to run a high-rate stream while scrolling up or typing in the composer\n\n",
            "```ts\nconst verified = await runTlaAndDst(coreReducer);\n```",
          ];

      for (const chunk of chunks) {
        if (request.signal.aborted) return;
        yield {
          type: "item_upsert",
          upsert: { kind: "text", id: "msg_demo", mode: "append", text: chunk },
        };
        await delay(lower.includes("stress") ? 18 : 35, request.signal);
      }

      yield { type: "usage", usedTokens: 320, contextSize: 200000, costUsd: 0 };
      yield { type: "complete", stopReason: "end_turn" };
    },

    async answerGate(
      _threadId: ThreadId,
      gateId: GateId,
      resolution: GateResolution,
    ): Promise<void> {
      pendingGates.get(gateId)?.(resolution);
    },
  };
}
