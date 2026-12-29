import { createResponsesAdapter } from "@chat/adapter-responses";
import type { ChatAdapter } from "@chat/core/contracts";
import { ChatStore } from "@chat/core/store";
import { createDemoAdapter } from "./demo-adapter.ts";

export type SeedThreadSpec = {
  readonly id: string;
  readonly title: string;
  readonly ageHours: number;
};

export function resolveSimulatorUrl(defaultUrl = "http://127.0.0.1:4100/v1/responses"): string {
  if (typeof window !== "undefined" && typeof window.location !== "undefined") {
    const param = new URLSearchParams(window.location.search).get("simUrl");
    if (param !== null && param.length > 0) return param;
  }
  return defaultUrl;
}

export function createExampleStore(options: {
  readonly defaultAdapterId: string;
  readonly defaultModelId: string;
  readonly extraModels?: readonly Pick<ChatAdapter, "id" | "name">[];
  readonly seedThreads: readonly SeedThreadSpec[];
}): ChatStore {
  const simUrl = resolveSimulatorUrl();
  const hasSimParam =
    typeof window !== "undefined" &&
    typeof window.location !== "undefined" &&
    new URLSearchParams(window.location.search).has("simUrl");

  const simulatorAdapter = createResponsesAdapter({
    id: "simulator",
    name: "Simulator SSE",
    baseUrl: simUrl,
    getApiKey: async () => "sim-local",
  });

  const adapters: ChatAdapter[] = [
    createDemoAdapter(options.defaultAdapterId, options.defaultModelId),
    ...(options.extraModels ?? []).map((m) => createDemoAdapter(m.id, m.name)),
    simulatorAdapter,
  ];

  const store = new ChatStore({ adapters });

  const now = Date.now();
  const activeAdapter = hasSimParam ? "simulator" : options.defaultAdapterId;

  for (const seed of options.seedThreads) {
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: seed.id,
      title: seed.title,
      adapterId: activeAdapter,
      modelId: options.defaultModelId,
      now: now - Math.round(seed.ageHours * 3_600_000),
    });
  }

  store.dispatch({
    type: "THREAD_CREATE",
    threadId: "t_active",
    title: "New Chat",
    adapterId: activeAdapter,
    modelId: options.defaultModelId,
    now,
  });

  return store;
}
