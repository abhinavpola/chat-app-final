import { useState } from "react";
import type { ChatAdapter } from "@chat/core/contracts";
import { createId as nextId } from "@chat/core/primitives";
import type { ThreadId } from "@chat/core/types";
import { shallowEqual, useChatStore, useStoreSelector } from "./store-hooks.tsx";

export type AdapterOption = Pick<ChatAdapter, "id" | "name"> & {
  readonly defaultModelId: string;
};

export type ThreadTimeBucket = "Today" | "Yesterday" | "Previous 7 Days" | "Older";

export type ThreadGroup = {
  readonly label: ThreadTimeBucket;
  readonly threadIds: readonly ThreadId[];
};

function classifyBucket(updatedAt: number, now: number): ThreadTimeBucket {
  const diffDays = (now - updatedAt) / 86_400_000;
  if (diffDays < 1) return "Today";
  if (diffDays < 2) return "Yesterday";
  if (diffDays < 7) return "Previous 7 Days";
  return "Older";
}

export function useThreadListController() {
  const store = useChatStore();
  const [searchQuery, setSearchQuery] = useState("");
  const activeThreadId = useStoreSelector((s) => s.activeThreadId);
  const threadMeta = useStoreSelector(
    (s) =>
      s.threadOrder
        .map((id) => {
          const t = s.threads[id];
          return t !== undefined ? { id, title: t.title, updatedAt: t.updatedAt } : null;
        })
        .filter((x): x is { id: ThreadId; title: string; updatedAt: number } => x !== null),
    (a, b) =>
      a.length === b.length &&
      a.every(
        (x, i) => x.id === b[i]!.id && x.title === b[i]!.title && x.updatedAt === b[i]!.updatedAt,
      ),
  );

  const q = searchQuery.trim().toLowerCase();
  const filtered =
    q.length === 0 ? threadMeta : threadMeta.filter((t) => t.title.toLowerCase().includes(q));

  const now = Date.now();
  const byBucket = new Map<ThreadTimeBucket, ThreadId[]>();
  for (const item of filtered) {
    const label = classifyBucket(item.updatedAt, now);
    const list = byBucket.get(label) ?? [];
    list.push(item.id);
    byBucket.set(label, list);
  }
  const groupedThreads: ThreadGroup[] = (
    ["Today", "Yesterday", "Previous 7 Days", "Older"] as const
  )
    .map((label) => ({ label, threadIds: byBucket.get(label) ?? [] }))
    .filter((g) => g.threadIds.length > 0);

  return {
    activeThreadId,
    threadIds: filtered.map((t) => t.id),
    groupedThreads,
    searchQuery,
    setSearchQuery,
    selectThread: (threadId: ThreadId) => store.dispatch({ type: "THREAD_SELECT", threadId }),
    deleteThread: (threadId: ThreadId) => store.dispatch({ type: "THREAD_DELETE", threadId }),
    createThread: (adapterId: string, modelId: string, title = "New chat") => {
      const threadId = nextId("t");
      store.dispatch({
        type: "THREAD_CREATE",
        threadId,
        title,
        adapterId,
        modelId,
        now: Date.now(),
      });
      return threadId;
    },
  };
}

export function useThreadSummary(threadId: ThreadId) {
  return useStoreSelector((s) => {
    const t = s.threads[threadId];
    if (t === undefined) return null;
    return {
      title: t.title,
      adapterId: t.adapterId,
      modelId: t.modelId,
      running: t.run.status !== "idle",
      pendingGates: t.pendingGateOrder.length,
      usedTokens: t.usage.usedTokens,
      costUsd: t.usage.costUsd,
    };
  }, shallowEqual);
}

export function useRightPanelController() {
  const store = useChatStore();
  const rightPanel = useStoreSelector((s) => s.rightPanel);

  return {
    rightPanel,
    openPanel: (panelId: string) => store.dispatch({ type: "PANEL_OPEN", panelId }),
    closePanel: () => store.dispatch({ type: "PANEL_CLOSE" }),
    togglePanel: (panelId: string) => {
      if (rightPanel.open && rightPanel.activePanelId === panelId) {
        store.dispatch({ type: "PANEL_CLOSE" });
      } else {
        store.dispatch({ type: "PANEL_OPEN", panelId });
      }
    },
  };
}
