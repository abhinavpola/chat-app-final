import { createHermesAdapter, type HermesChatAdapter } from "@chat/adapter-hermes";
import type { AdapterEvent, AdapterRunRequest, ChatAdapter } from "@chat/core/contracts";
import type { GateId, GateResolution, ThreadId } from "@chat/core/types";

export type HermesRuntimeConfig = {
  gatewayUrl: string;
  accessJwt: string | null;
  webSearchEnabled: boolean;
  deepReasoningEnabled: boolean;
  autoSpeakReplies: boolean;
};

export type BrowserSandboxState = {
  readonly active: boolean;
  readonly url: string;
  readonly leaseLabel: string;
};

export const HERMES_MODELS = [
  { id: "hermes-sonnet", name: "Sonnet 4", defaultModelId: "anthropic/claude-sonnet-4" },
  { id: "hermes-opus", name: "Opus 4", defaultModelId: "anthropic/claude-opus-4" },
  { id: "hermes-gpt", name: "GPT-5", defaultModelId: "openai/gpt-5" },
] as const;

export function deriveBrowserUrl(gatewayUrl: string): string {
  try {
    const parsed = new URL(gatewayUrl);
    const parts = parsed.hostname.split(".");
    if (parts.length >= 2) {
      parts[0] = "browser";
      return `${parsed.protocol}//${parts.join(".")}`;
    }
  } catch {
    // fallback below
  }
  return "https://browser.example.com";
}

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

function extractPromptAndFiles(request: AdapterRunRequest): { text: string; files: string[] } {
  const last = request.messages[request.messages.length - 1];
  if (last === undefined) return { text: "", files: [] };
  const textParts: string[] = [];
  const files: string[] = [];
  for (const id of last.itemOrder) {
    const item = last.items[id];
    if (item?.kind === "text") textParts.push(item.text);
    if (item?.kind === "attachment") files.push(item.name);
  }
  return { text: textParts.join("\n"), files };
}

export function createPersonalAgentAdapter(options: {
  readonly id: string;
  readonly name: string;
  readonly getConfig: () => HermesRuntimeConfig;
  readonly onSandboxChange?: (sandbox: BrowserSandboxState) => void;
}): ChatAdapter {
  const pendingGates = new Map<GateId, (resolution: GateResolution) => void>();
  let activeLiveAdapter: HermesChatAdapter | null = null;

  return {
    id: options.id,
    name: options.name,
    kind: "acp",

    async *run(request: AdapterRunRequest): AsyncIterable<AdapterEvent> {
      const cfg = options.getConfig();

      if (cfg.gatewayUrl.trim().length > 0 && cfg.accessJwt !== null && cfg.accessJwt.length > 0) {
        const live = createHermesAdapter({
          id: options.id,
          name: options.name,
          baseUrl: cfg.gatewayUrl.trim(),
          getCredentials: () => ({ jwt: options.getConfig().accessJwt }),
          getTools: () =>
            options.getConfig().webSearchEnabled ? [{ type: "web_search_preview" }] : [],
          getReasoningEffort: () => (options.getConfig().deepReasoningEnabled ? "high" : undefined),
          onBrowserSandbox: (ev) => {
            options.onSandboxChange?.({
              active: ev.active,
              url: ev.url.length > 0 ? ev.url : deriveBrowserUrl(cfg.gatewayUrl),
              leaseLabel: ev.leaseLabel ?? "2h",
            });
          },
        });
        activeLiveAdapter = live;
        try {
          yield* live.run(request);
        } finally {
          activeLiveAdapter = null;
        }
        return;
      }

      const { text: prompt, files } = extractPromptAndFiles(request);
      const lower = prompt.toLowerCase();
      const wantsSearch =
        cfg.webSearchEnabled ||
        /\b(search|web|latest|news|compare|price|flight|weather|kyoto|research)\b/.test(lower);
      const wantsBrowser = /\b(browser|chrome|login|gmail|calendar|book|sandbox|takeover)\b/.test(
        lower,
      );
      const wantsApproval = /\b(send|email|delete|approve|purchase|revoke)\b/.test(lower);

      if (cfg.deepReasoningEnabled || wantsSearch || files.length > 0) {
        yield {
          type: "item_upsert",
          upsert: {
            kind: "reasoning",
            id: "rs_hermes",
            mode: "append",
            text:
              files.length > 0
                ? `Inspecting ${files.join(", ")}…`
                : wantsSearch
                  ? "Querying live sources and verifying details…"
                  : "Synthesizing answer…",
            status: "streaming",
          },
        };
        await delay(140, request.signal);
        if (request.signal.aborted) return;
        yield {
          type: "item_upsert",
          upsert: {
            kind: "reasoning",
            id: "rs_hermes",
            mode: "append",
            status: "completed",
            summary: cfg.deepReasoningEnabled ? "Thought · 1.6s" : "Thought · 0.9s",
          },
        };
      }

      if (wantsBrowser) {
        yield {
          type: "item_upsert",
          upsert: {
            kind: "tool_call",
            id: "tc_browser",
            title: "browser_session.py start --hours 2",
            toolKind: "execute",
            status: "completed",
            outputReplace: "Browser sandbox ready",
          },
        };
        options.onSandboxChange?.({
          active: true,
          url: deriveBrowserUrl(cfg.gatewayUrl),
          leaseLabel: "1h 59m",
        });
      }

      if (wantsApproval) {
        const gateId = `hermes_gate_${request.runId}`;
        yield {
          type: "gate_open",
          gate: {
            kind: "permission",
            id: gateId,
            sessionId: options.id,
            title: "Approve action",
            description: "Allow Hermes to run this external action once?",
            background: false,
            options: [
              { id: "allow_once", label: "Approve", kind: "allow_once" },
              { id: "deny", label: "Decline", kind: "reject_once" },
            ],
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
        const approved = resolution.kind === "permission" && resolution.outcome === "selected";
        yield {
          type: "item_upsert",
          upsert: {
            kind: "notice",
            id: "notice_gate",
            level: approved ? "info" : "warning",
            message: approved ? "Approved." : "Declined.",
          },
        };
      }

      if (wantsSearch) {
        yield {
          type: "item_upsert",
          upsert: {
            kind: "tool_call",
            id: "tc_web",
            title: `web_search: ${prompt.slice(0, 44) || "briefing"}`,
            toolKind: "search",
            status: "completed",
            outputReplace: "3 sources",
          },
        };
        const citations = [
          {
            id: "cit_1",
            title: "Japan Guide — Kyoto Foliage",
            url: "https://www.japan-guide.com/e/e2014.html",
            snippet: "Peak crimson foliage typically spans mid-to-late November.",
          },
          {
            id: "cit_2",
            title: "JAL SFO -> KIX Direct Fares",
            url: "https://www.jal.co.jp/jp/en/",
            snippet: "Nonstop 787-9 Dreamliner departs 12:10 PM.",
          },
          {
            id: "cit_3",
            title: "Hoshinoya Kyoto Availability",
            url: "https://hoshinoya.com/kyoto/en/",
            snippet: "Riverside pavilion rooms open Nov 21–24.",
          },
        ];
        for (const c of citations) {
          yield { type: "item_upsert", upsert: { kind: "citation", ...c } };
        }
      }

      const chunks =
        files.length > 0
          ? [
              `### ${files.join(", ")}\n\n`,
              "- **Summary:** Document parsed cleanly with no missing sections.\n",
              "- **Key items:** Deadlines and totals are ready to compare or export.\n",
            ]
          : wantsBrowser
            ? [
                `### Browser ready\n\n`,
                `Tap **Open** above to sign in or finish 2FA. Session clears automatically when you tap **End**.\n`,
              ]
            : [
                `### Briefing\n\n`,
                "| Route | Timing | Estimate |\n|---|---|---|\n| **JAL Nonstop** | SFO → KIX · 11h 25m | $1,140 |\n| **ANA Direct** | SFO → HND · 10h 55m | $1,080 |\n\n",
                "> Nonstop into KIX saves a 2.5h Shinkansen transfer with luggage.",
              ];

      for (const chunk of chunks) {
        if (request.signal.aborted) return;
        yield {
          type: "item_upsert",
          upsert: { kind: "text", id: "msg_hermes", mode: "append", text: chunk },
        };
        await delay(26, request.signal);
      }

      yield { type: "usage", usedTokens: 480, contextSize: 200000, costUsd: 0.0016 };
      yield { type: "complete", stopReason: "end_turn" };
    },

    async answerGate(threadId: ThreadId, gateId: GateId, resolution: GateResolution) {
      if (activeLiveAdapter?.answerGate !== undefined) {
        await activeLiveAdapter.answerGate(threadId, gateId, resolution);
        return;
      }
      pendingGates.get(gateId)?.(resolution);
    },
  };
}
