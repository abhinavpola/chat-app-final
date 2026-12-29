import { createInitialState, reduce } from "@chat/core/reducer";
import { ChatStore } from "@chat/core/store";
import { ROOT_PARENT_KEY, type AppState, type MessageNode, type Thread } from "@chat/core/types";
import {
  createPersonalAgentAdapter,
  HERMES_MODELS,
  type BrowserSandboxState,
  type HermesRuntimeConfig,
} from "./hermes-adapter.ts";

export function buildSeedState(now: number): AppState {
  let state = createInitialState();

  const create = (id: string, title: string, ageMs: number) => {
    state = reduce(state, {
      type: "THREAD_CREATE",
      threadId: id,
      title,
      adapterId: "hermes-sonnet",
      modelId: "anthropic/claude-sonnet-4",
      now: now - ageMs,
    }).state;
  };

  create("t_voice", "Morning Voice Briefing", 3_600_000 * 74);
  create("t_docs", "Q4 Family Tax & Budget Review", 3_600_000 * 26);
  create("t_kyoto", "Kyoto Autumn Itinerary & Flights", 3_600_000 * 2);
  create("t_home", "New Folio", 0);

  const kyotoBase = state.threads["t_kyoto"]!;
  const u1: MessageNode = {
    id: "ku1",
    parentId: null,
    role: "user",
    status: "complete",
    createdAt: now - 7_200_000,
    externalId: null,
    errorMessage: null,
    itemOrder: ["ku1_att", "ku1_txt"],
    items: {
      ku1_att: {
        kind: "attachment",
        id: "ku1_att",
        name: "Kyoto-Shortlist.pdf",
        mimeType: "application/pdf",
        uri: "file:///Kyoto-Shortlist.pdf",
        sizeBytes: 842_000,
      },
      ku1_txt: {
        kind: "text",
        id: "ku1_txt",
        text: "Compare our shortlist ryokans in Kyoto for late November, check direct flights from SFO, and start a browser sandbox for JAL.",
      },
    },
  };
  const a1: MessageNode = {
    id: "ka1",
    parentId: "ku1",
    role: "assistant",
    status: "complete",
    createdAt: now - 7_180_000,
    externalId: null,
    errorMessage: null,
    itemOrder: ["ka1_rs", "ka1_tc", "ka1_c1", "ka1_c2", "ka1_c3", "ka1_txt"],
    items: {
      ka1_rs: {
        kind: "reasoning",
        id: "ka1_rs",
        text: "Parsed Kyoto-Shortlist.pdf (3 ryokans), checked SFO->KIX fares, and started browser sandbox.",
        status: "completed",
        summary: "Thought · 1.4s",
      },
      ka1_tc: {
        kind: "tool_call",
        id: "ka1_tc",
        title: "web_search + browser_session.py start --hours 2",
        toolKind: "search",
        status: "completed",
        inputText: "",
        outputText: "3 sources · sandbox ready",
        locations: [],
        content: [],
        cancellable: false,
      },
      ka1_c1: {
        kind: "citation",
        id: "ka1_c1",
        title: "Japan Guide — Kyoto Foliage",
        url: "https://www.japan-guide.com/e/e2014.html",
        snippet: "Peak autumn color around Higashiyama peaks Nov 18–29.",
      },
      ka1_c2: {
        kind: "citation",
        id: "ka1_c2",
        title: "JAL SFO -> KIX Direct Fares",
        url: "https://www.jal.co.jp/jp/en/",
        snippet: "Nonstop 787-9 Dreamliner departs 12:10 PM.",
      },
      ka1_c3: {
        kind: "citation",
        id: "ka1_c3",
        title: "Hoshinoya Kyoto Availability",
        url: "https://hoshinoya.com/kyoto/en/",
        snippet: "Riverside pavilion rooms open Nov 21–24.",
      },
      ka1_txt: {
        kind: "text",
        id: "ka1_txt",
        text:
          "### Kyoto Shortlist — Late November\n\n" +
          "Your shortlist lines up with peak autumn foliage around **Nov 20–26**.\n\n" +
          "| Ryokan | District | Nightly | Walk to Foliage |\n|---|---|---|---|\n| **Hoshinoya** | Arashiyama | $780 | Private boat · 5m |\n| **Tawaraya** | Nakagyo | $690 | Quiet central · 12m |\n| **Sowaka** | Gion Yasaka | $540 | Kodai-ji · 4m |\n\n" +
          "**Flight pick:** JAL nonstop `SFO -> KIX` is **$1,140 round-trip** with arrival before sunset.",
      },
    },
  };

  const kyotoThread: Thread = {
    ...kyotoBase,
    nodes: { ku1: u1, ka1: a1 },
    rootIds: ["ku1"],
    activeChildByParent: { [ROOT_PARENT_KEY]: "ku1", ku1: "ka1" },
    usage: { usedTokens: 1240, contextSize: 200000, costUsd: 0.0042 },
  };

  const docsBase = state.threads["t_docs"]!;
  const du1: MessageNode = {
    id: "du1",
    parentId: null,
    role: "user",
    status: "complete",
    createdAt: now - 3_600_000 * 26,
    externalId: null,
    errorMessage: null,
    itemOrder: ["du1_att", "du1_txt"],
    items: {
      du1_att: {
        kind: "attachment",
        id: "du1_att",
        name: "Q4-Household-Ledger.csv",
        mimeType: "text/csv",
        uri: "file:///Q4-Household-Ledger.csv",
        sizeBytes: 128_400,
      },
      du1_txt: {
        kind: "text",
        id: "du1_txt",
        text: "Flag recurring subscriptions that increased this quarter and summarize deductible expenses.",
      },
    },
  };
  const da1: MessageNode = {
    id: "da1",
    parentId: "du1",
    role: "assistant",
    status: "complete",
    createdAt: now - 3_600_000 * 25.9,
    externalId: null,
    errorMessage: null,
    itemOrder: ["da1_txt"],
    items: {
      da1_txt: {
        kind: "text",
        id: "da1_txt",
        text:
          "### Q4 Ledger Highlights\n\n" +
          "- **2 subscriptions increased:** Cloud storage (`+$3/mo`) and Fiber (`+$10/mo`).\n" +
          "- **Deductible total:** **$4,280** across hardware and charitable receipts.",
      },
    },
  };
  const docsThread: Thread = {
    ...docsBase,
    nodes: { du1, da1 },
    rootIds: ["du1"],
    activeChildByParent: { [ROOT_PARENT_KEY]: "du1", du1: "da1" },
  };

  return {
    ...state,
    threads: {
      ...state.threads,
      t_kyoto: kyotoThread,
      t_docs: docsThread,
    },
  };
}

export function createPersonalAgentRuntime(
  initialConfig: HermesRuntimeConfig,
  onSandboxChange: (sandbox: BrowserSandboxState) => void,
  initialThreadId: "t_home" | "t_kyoto" = "t_home",
  hydratedState?: AppState | null,
): { readonly store: ChatStore; readonly setConfig: (next: HermesRuntimeConfig) => void } {
  let currentConfig = initialConfig;
  const adapters = HERMES_MODELS.map((m) =>
    createPersonalAgentAdapter({
      id: m.id,
      name: m.name,
      getConfig: () => currentConfig,
      onSandboxChange,
    }),
  );

  const baseState = hydratedState ?? buildSeedState(Date.now());
  const store = new ChatStore({
    adapters,
    initialState: {
      ...baseState,
      activeThreadId:
        hydratedState !== undefined && hydratedState !== null
          ? baseState.activeThreadId
          : initialThreadId,
    },
  });
  return {
    store,
    setConfig: (next) => {
      currentConfig = next;
    },
  };
}
