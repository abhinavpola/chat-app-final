import { useState } from "react";
import { getActiveNodeIds, getActivePath, getChildrenOf } from "@chat/core/dag";
import { createId as nextId } from "@chat/core/primitives";
import type {
  GateId,
  GateResolution,
  NodeId,
  PendingGate,
  Thread,
  ThreadId,
} from "@chat/core/types";
import { shallowEqual, useChatStore, useStoreSelector } from "./store-hooks.tsx";
import { selectArtifacts, type CollectedArtifacts } from "./thread-artifacts.ts";
import type { AdapterOption } from "./thread-hooks.ts";
export type { CollectedArtifacts } from "./thread-artifacts.ts";

export type ApprovalInboxEntry = {
  readonly threadId: ThreadId;
  readonly threadTitle: Thread["title"];
  readonly gate: PendingGate;
};

export type ThreadRunBucket = "running" | "approval" | "queued" | "idle";

export type ThreadInboxStatus = Pick<
  Thread,
  "id" | "title" | "adapterId" | "modelId" | "updatedAt"
> & {
  readonly bucket: ThreadRunBucket;
  readonly pendingGates: number;
  readonly queuedCount: number;
  readonly usedTokens: number;
  readonly costUsd: number;
};

export type TurnPair = {
  readonly userNodeId: NodeId;
  readonly assistantNodeId: NodeId | null;
  readonly siblingAssistantIds: readonly NodeId[];
};

function arraysRefEqual<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
}

function inboxEntriesEqual(
  a: readonly ApprovalInboxEntry[],
  b: readonly ApprovalInboxEntry[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (x, i) =>
        x.threadId === b[i]!.threadId &&
        x.threadTitle === b[i]!.threadTitle &&
        Object.is(x.gate, b[i]!.gate),
    )
  );
}

function threadStatusesEqual(
  a: readonly ThreadInboxStatus[],
  b: readonly ThreadInboxStatus[],
): boolean {
  return a.length === b.length && a.every((x, i) => shallowEqual(x, b[i]!));
}

function turnPairsEqual(a: readonly TurnPair[], b: readonly TurnPair[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (x, i) =>
        x.userNodeId === b[i]!.userNodeId &&
        x.assistantNodeId === b[i]!.assistantNodeId &&
        shallowEqual(x.siblingAssistantIds, b[i]!.siblingAssistantIds),
    )
  );
}

function artifactsEqual(a: CollectedArtifacts, b: CollectedArtifacts): boolean {
  if (a === b) return true;
  return (
    arraysRefEqual(a.terminals, b.terminals) &&
    arraysRefEqual(a.plans, b.plans) &&
    arraysRefEqual(a.subagents, b.subagents) &&
    arraysRefEqual(a.citations, b.citations) &&
    arraysRefEqual(a.toolCalls, b.toolCalls) &&
    arraysRefEqual(a.reasoning, b.reasoning)
  );
}

export function useSideChatController(threadId: ThreadId) {
  const store = useChatStore();
  const [draft, setDraft] = useState("");

  const activeSideChatId = useStoreSelector((s) => s.threads[threadId]?.activeSideChatId ?? null);
  const sideChatCount = useStoreSelector((s) => s.threads[threadId]?.sideChatIds.length ?? 0);
  const sideChat = useStoreSelector((s) => {
    const id = s.threads[threadId]?.activeSideChatId;
    return id !== null && id !== undefined ? (s.sideChats[id] ?? null) : null;
  });
  const messageNodeIds = useStoreSelector((s) => {
    const id = s.threads[threadId]?.activeSideChatId;
    const sc = id !== null && id !== undefined ? s.sideChats[id] : undefined;
    return sc !== undefined ? getActiveNodeIds(sc) : [];
  }, shallowEqual);

  const openForNode = (anchorNodeId: NodeId, anchorQuote: string | null = null) => {
    store.dispatch({
      type: "SIDE_CHAT_OPEN",
      threadId,
      sideChatId: nextId("sc"),
      anchorNodeId,
      anchorQuote,
      now: Date.now(),
    });
  };

  const close = () => store.dispatch({ type: "SIDE_CHAT_CLOSE", threadId });

  const submitText = (text: string) => {
    if (activeSideChatId === null) return;
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    store.dispatch({
      type: "SIDE_CHAT_SUBMIT",
      sideChatId: activeSideChatId,
      text: trimmed,
      userNodeId: nextId("su"),
      assistantNodeId: nextId("sa"),
      runId: nextId("sr"),
      now: Date.now(),
    });
  };

  const submitDraft = () => {
    if (draft.trim().length === 0) return;
    const text = draft;
    setDraft("");
    submitText(text);
  };

  const stop = () => {
    if (activeSideChatId === null) return;
    store.dispatch({ type: "SIDE_CHAT_STOP", sideChatId: activeSideChatId, now: Date.now() });
  };

  return {
    activeSideChatId,
    sideChat,
    sideChatCount,
    messageNodeIds,
    isOpen: activeSideChatId !== null && sideChat !== null,
    isRunning: sideChat !== null && sideChat.run.status !== "idle",
    draft,
    setDraft,
    openForNode,
    close,
    submitText,
    submitDraft,
    stop,
  };
}

export function useApprovalInbox() {
  const store = useChatStore();

  const entries = useStoreSelector((s): readonly ApprovalInboxEntry[] => {
    const out: ApprovalInboxEntry[] = [];
    for (const threadId of s.threadOrder) {
      const t = s.threads[threadId];
      if (t === undefined) continue;
      for (const gateId of t.pendingGateOrder) {
        const gate = t.pendingGates[gateId];
        if (gate !== undefined) {
          out.push({ threadId, threadTitle: t.title, gate });
        }
      }
    }
    return out;
  }, inboxEntriesEqual);

  const threadStatuses = useStoreSelector((s): readonly ThreadInboxStatus[] => {
    const out: ThreadInboxStatus[] = [];
    for (const id of s.threadOrder) {
      const t = s.threads[id];
      if (t === undefined) continue;
      const pendingGates = t.pendingGateOrder.length;
      const queuedCount = t.queue.length;
      const bucket: ThreadRunBucket =
        pendingGates > 0
          ? "approval"
          : t.run.status !== "idle"
            ? "running"
            : queuedCount > 0
              ? "queued"
              : "idle";
      out.push({
        id: t.id,
        title: t.title,
        adapterId: t.adapterId,
        modelId: t.modelId,
        updatedAt: t.updatedAt,
        bucket,
        pendingGates,
        queuedCount,
        usedTokens: t.usage.usedTokens ?? 0,
        costUsd: t.usage.costUsd ?? 0,
      });
    }
    return out;
  }, threadStatusesEqual);

  let runningCount = 0;
  let queuedCount = 0;
  let totalTokens = 0;
  let totalCostUsd = 0;
  for (const t of threadStatuses) {
    if (t.bucket === "running") runningCount += 1;
    queuedCount += t.queuedCount;
    totalTokens += t.usedTokens;
    totalCostUsd += t.costUsd;
  }

  const resolveGate = (threadId: ThreadId, gateId: GateId, resolution: GateResolution) => {
    store.dispatch({
      type: "GATE_RESOLVE",
      threadId,
      gateId,
      resolution,
      now: Date.now(),
    });
  };

  const stopThread = (threadId: ThreadId) => {
    store.dispatch({ type: "RUN_STOP", threadId, now: Date.now() });
  };

  const submitToThread = (threadId: ThreadId, text: string) => {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId,
      text: trimmed,
      userNodeId: nextId("u"),
      assistantNodeId: nextId("a"),
      runId: nextId("r"),
      queueItemId: nextId("q"),
      now: Date.now(),
    });
  };

  return {
    entries,
    threadStatuses,
    overview: {
      totalThreads: threadStatuses.length,
      runningCount,
      pendingGateCount: entries.length,
      queuedCount,
      totalTokens,
      totalCostUsd,
    },
    resolveGate,
    stopThread,
    submitToThread,
  };
}

export function useTurnPairs(threadId: ThreadId) {
  const store = useChatStore();

  const pairs = useStoreSelector((s): readonly TurnPair[] => {
    const t = s.threads[threadId];
    if (t === undefined) return [];
    const path = getActivePath(t);
    const out: TurnPair[] = [];
    for (let i = 0; i < path.length; i += 1) {
      const node = path[i]!;
      if (node.role !== "user") continue;
      const nextNode = path[i + 1];
      const assistantNodeId =
        nextNode !== undefined && nextNode.role === "assistant" && nextNode.parentId === node.id
          ? nextNode.id
          : null;
      const siblingAssistantIds = getChildrenOf(t, node.id).filter(
        (cid) => t.nodes[cid]?.role === "assistant",
      );
      out.push({ userNodeId: node.id, assistantNodeId, siblingAssistantIds });
    }
    return out;
  }, turnPairsEqual);

  const replayWithAdapter = (userNodeId: NodeId, adapter: AdapterOption) => {
    store.dispatch({
      type: "THREAD_SET_MODEL",
      threadId,
      adapterId: adapter.id,
      modelId: adapter.defaultModelId,
    });
    store.dispatch({
      type: "MESSAGE_REPLAY",
      threadId,
      targetNodeId: userNodeId,
      assistantNodeId: nextId("a"),
      runId: nextId("r"),
      now: Date.now(),
    });
  };

  const selectAssistantBranch = (userNodeId: NodeId, assistantNodeId: NodeId) => {
    store.dispatch({
      type: "BRANCH_SWITCH",
      threadId,
      parentId: userNodeId,
      childId: assistantNodeId,
    });
  };

  return { pairs, replayWithAdapter, selectAssistantBranch };
}

export function useThreadArtifacts(threadId: ThreadId): CollectedArtifacts {
  return useStoreSelector((s) => selectArtifacts(s.threads[threadId]), artifactsEqual);
}
