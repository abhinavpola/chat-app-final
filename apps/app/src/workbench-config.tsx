import { useEffect, useState } from "react";
import { SafeAreaView } from "react-native";
import { createAcpV2Adapter } from "@chat/adapter-acp";
import { createOpenAIResponsesAdapter, createOpenRouterAdapter } from "@chat/adapter-responses";
import { deserializeAppState, serializeAppState } from "@chat/core/persistence";
import { createInitialState, reduce } from "@chat/core/reducer";
import { ChatStore } from "@chat/core/store";
import type { AdapterOption } from "@chat/ui/primitives";
import { ChatStoreProvider } from "@chat/ui/store-hooks";
import { ThemeProvider } from "@chat/ui/theme-context";
import { createBrowserPanel } from "@chat/workbench/browser-panel";
import { createDiffsPanel } from "@chat/workbench/diffs-panel";
import { createWorkbenchPanelRegistry } from "@chat/workbench/panel-registry";
import { WorkbenchShell } from "@chat/workbench/workbench-shell";
import { resolveHostBridge } from "./host-bridge-client";
import { SECRET_OPENAI_KEY, SECRET_OPENROUTER_KEY, SettingsModal } from "./settings-modal.tsx";
import { createShowcaseAdapter } from "./showcase-adapter.ts";
import { workbenchConfigStyles as styles } from "./workbench-config.styles.ts";

const STORAGE_STATE_KEY = "chat_workbench_state_v1";

function resolveSimulatorUrl(): string {
  if (typeof window !== "undefined" && typeof window.location?.search === "string") {
    const param = new URLSearchParams(window.location.search).get("simUrl");
    if (param !== null && param.length > 0) return param;
  }
  return "http://127.0.0.1:4100/v1/responses";
}

const host = resolveHostBridge();

const panelRegistry = createWorkbenchPanelRegistry([createDiffsPanel(), createBrowserPanel()]);

const adapterChoices: readonly AdapterOption[] = [
  { id: "showcase", name: "Showcase", defaultModelId: "demo" },
  { id: "simulator", name: "Simulator", defaultModelId: "lorem-sim" },
  { id: "openrouter", name: "OpenRouter", defaultModelId: "anthropic/claude-sonnet-4.5" },
  { id: "openai", name: "OpenAI", defaultModelId: "gpt-5" },
  ...(host.acp !== undefined
    ? [{ id: "acp-claude", name: "ACP v2", defaultModelId: "default" } as const]
    : []),
];

function loadInitialWebState() {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(STORAGE_STATE_KEY);
    if (raw === null) return undefined;
    const parsed = deserializeAppState(raw);
    if (parsed === null || parsed.threadOrder.length === 0) return undefined;
    return reduce(createInitialState(), { type: "STATE_HYDRATE", snapshot: parsed }).state;
  } catch {
    return undefined;
  }
}

const initialState = loadInitialWebState();

const store = new ChatStore({
  initialState,
  adapters: [
    createShowcaseAdapter(),
    createOpenAIResponsesAdapter({
      id: "simulator",
      name: "Lorem Simulator",
      baseUrl: resolveSimulatorUrl(),
      getApiKey: () => "sim-local",
    }),
    createOpenRouterAdapter({
      getApiKey: () => host.secrets.getSecret(SECRET_OPENROUTER_KEY),
    }),
    createOpenAIResponsesAdapter({
      getApiKey: () => host.secrets.getSecret(SECRET_OPENAI_KEY),
    }),
    ...(host.acp !== undefined
      ? [
          createAcpV2Adapter({
            id: "acp-claude",
            name: "Claude Code (ACP v2)",
            cwd: ".",
            transport: {
              kind: "stdio",
              command: "npx",
              args: ["@agentclientprotocol/claude-agent-acp"],
              host,
            },
          }),
        ]
      : []),
  ],
});

function createDefaultThread(): void {
  const id = `thread_${Date.now().toString(36)}`;
  store.dispatch({
    type: "THREAD_CREATE",
    threadId: id,
    title: "New thread",
    adapterId: "showcase",
    modelId: "demo",
    now: Date.now(),
  });
}

if (store.getState().threadOrder.length === 0) {
  createDefaultThread();
}

export function ChatWorkbenchApp() {
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    let hydrated = initialState !== undefined;
    void (async () => {
      if (!hydrated) {
        const raw = await host.storage.getItem(STORAGE_STATE_KEY);
        if (raw !== null) {
          const restored = deserializeAppState(raw);
          if (restored !== null && restored.threadOrder.length > 0 && store.getState().seq <= 1) {
            store.dispatch({ type: "STATE_HYDRATE", snapshot: restored });
          }
        }
      }
      hydrated = true;
    })();

    let persistTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = store.subscribe((state) => {
      if (!hydrated) return;
      if (persistTimer !== null) clearTimeout(persistTimer);
      persistTimer = setTimeout(() => {
        void host.storage.setItem(STORAGE_STATE_KEY, serializeAppState(state));
      }, 400);
    });

    return () => {
      if (persistTimer !== null) clearTimeout(persistTimer);
      unsub();
    };
  }, []);

  return (
    <ThemeProvider initialMode="dark">
      <ChatStoreProvider store={store}>
        <SafeAreaView style={styles.root}>
          <WorkbenchShell
            host={host}
            panelRegistry={panelRegistry}
            adapters={adapterChoices}
            onNewThread={createDefaultThread}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <SettingsModal
            visible={settingsOpen}
            host={host}
            onClose={() => setSettingsOpen(false)}
          />
        </SafeAreaView>
      </ChatStoreProvider>
    </ThemeProvider>
  );
}
