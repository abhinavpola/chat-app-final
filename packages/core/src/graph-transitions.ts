import { getActiveTipId, getNode, parentKey } from "./dag.ts";
import type { Effect, ReduceResult } from "./events.ts";
import { applyItemUpsert } from "./item-upsert.ts";
import type {
  AppState,
  AttachmentItem,
  GateId,
  ItemUpsert,
  MessageItem,
  MessageNode,
  MessageRole,
  NodeId,
  RunId,
  RunnableGraph,
  SideChat,
  Thread,
  TurnIds,
} from "./types.ts";

export function makeMessageNode(
  id: NodeId,
  parentId: NodeId | null,
  role: Extract<MessageRole, "user" | "assistant">,
  status: MessageNode["status"],
  now: number,
  text = "",
  attachments: readonly AttachmentItem[] = [],
): MessageNode {
  const items: Record<string, MessageItem> = {};
  const itemOrder: string[] = [];
  for (const att of attachments) {
    items[att.id] = att;
    itemOrder.push(att.id);
  }
  if (text.length > 0 || role === "user") {
    const textItemId = `${id}:text`;
    items[textItemId] = { kind: "text", id: textItemId, text };
    itemOrder.push(textItemId);
  }
  return {
    id,
    parentId,
    role,
    status,
    itemOrder,
    items,
    externalId: null,
    errorMessage: null,
    createdAt: now,
  };
}

export function patchNodeStatus(
  graph: RunnableGraph,
  nodeId: NodeId,
  status: MessageNode["status"],
  errorMessage?: string | null,
): Readonly<Record<NodeId, MessageNode>> {
  const node = getNode(graph, nodeId);
  if (node === undefined) return graph.nodes;
  return {
    ...graph.nodes,
    [nodeId]: {
      ...node,
      status,
      ...(errorMessage !== undefined ? { errorMessage } : {}),
    },
  };
}

export function appendTurnToGraph<G extends RunnableGraph>(
  graph: G,
  parentId: NodeId | null,
  ids: TurnIds,
  text: string,
  attachments: readonly AttachmentItem[],
  now: number,
): G {
  const userNode = makeMessageNode(
    ids.userNodeId,
    parentId,
    "user",
    "complete",
    now,
    text,
    attachments,
  );
  const assistantNode = makeMessageNode(
    ids.assistantNodeId,
    ids.userNodeId,
    "assistant",
    "streaming",
    now,
  );
  return {
    ...graph,
    nodes: { ...graph.nodes, [ids.userNodeId]: userNode, [ids.assistantNodeId]: assistantNode },
    rootIds: parentId === null ? [...graph.rootIds, ids.userNodeId] : graph.rootIds,
    activeChildByParent: {
      ...graph.activeChildByParent,
      [parentKey(parentId)]: ids.userNodeId,
      [ids.userNodeId]: ids.assistantNodeId,
    },
    run: {
      status: "running",
      runId: ids.runId,
      userNodeId: ids.userNodeId,
      assistantNodeId: ids.assistantNodeId,
    },
  };
}

export function upsertGraphRunItem<G extends RunnableGraph>(
  graph: G,
  runId: RunId,
  upsert: ItemUpsert,
  externalMessageId?: string,
): G | null {
  if (graph.run.status !== "running" || graph.run.runId !== runId) return null;
  const assistantNode = graph.run.assistantNode ?? graph.nodes[graph.run.assistantNodeId];
  if (assistantNode === undefined) return null;
  const updated = applyItemUpsert(assistantNode, upsert, externalMessageId);
  return { ...graph, run: { ...graph.run, assistantNode: updated } };
}

export function stopGraphRun<G extends RunnableGraph>(
  graph: G,
): { readonly graph: G; readonly runId: RunId } | null {
  if (graph.run.status !== "running") return null;
  return {
    runId: graph.run.runId,
    graph: {
      ...graph,
      nodes: patchNodeStatus(graph, graph.run.assistantNodeId, "cancelled"),
      run: {
        status: "cancelling",
        runId: graph.run.runId,
        userNodeId: graph.run.userNodeId,
        assistantNodeId: graph.run.assistantNodeId,
      },
    },
  };
}

export function finishGraphRun<G extends RunnableGraph>(
  graph: G,
  runId: RunId,
  status: MessageNode["status"],
  errorMessage?: string | null,
): G | null {
  if (graph.run.status === "idle" || graph.run.runId !== runId) return null;
  return {
    ...graph,
    nodes: patchNodeStatus(graph, graph.run.assistantNodeId, status, errorMessage),
    run: { status: "idle" },
  };
}

export function abortActiveThreadRun(thread: Thread): {
  readonly thread: Thread;
  readonly effects: Effect[];
} {
  if (thread.run.status === "idle") {
    return { thread, effects: [] };
  }
  const prev = getNode(thread, thread.run.assistantNodeId);
  const nodes =
    prev !== undefined && prev.status === "streaming"
      ? patchNodeStatus(thread, prev.id, "cancelled")
      : thread.nodes;
  return {
    thread: { ...thread, nodes, run: { status: "idle" } },
    effects: [{ type: "ABORT_RUN", threadId: thread.id, runId: thread.run.runId }],
  };
}

export function startThreadTurn(
  thread: Thread,
  parentId: NodeId | null,
  ids: TurnIds,
  text: string,
  attachments: readonly AttachmentItem[],
  now: number,
): { readonly thread: Thread; readonly effect: Effect } {
  return {
    thread: { ...appendTurnToGraph(thread, parentId, ids, text, attachments, now), updatedAt: now },
    effect: {
      type: "START_RUN",
      threadId: thread.id,
      runId: ids.runId,
      userNodeId: ids.userNodeId,
      assistantNodeId: ids.assistantNodeId,
    },
  };
}

export function maybeDrainQueue(
  thread: Thread,
  nextIds: TurnIds | undefined,
  now: number,
): { readonly thread: Thread; readonly effects: readonly Effect[] } {
  if (
    thread.run.status !== "idle" ||
    thread.pendingGateOrder.length > 0 ||
    thread.queue.length === 0 ||
    nextIds === undefined
  ) {
    return { thread, effects: [] };
  }
  const head = thread.queue[0];
  if (head === undefined) return { thread, effects: [] };
  const started = startThreadTurn(
    { ...thread, queue: thread.queue.slice(1) },
    getActiveTipId(thread),
    nextIds,
    head.text,
    head.attachments,
    now,
  );
  return { thread: started.thread, effects: [started.effect] };
}

export function createEmptyThread(
  id: string,
  title: string,
  adapterId: string,
  modelId: string,
  now: number,
): Thread {
  return {
    id,
    title,
    adapterId,
    modelId,
    externalSessionId: null,
    nodes: {},
    rootIds: [],
    activeChildByParent: {},
    run: { status: "idle" },
    queue: [],
    pendingGates: {},
    pendingGateOrder: [],
    sideChatIds: [],
    activeSideChatId: null,
    usage: { usedTokens: null, contextSize: null, costUsd: null },
    createdAt: now,
    updatedAt: now,
  };
}

export function createEmptySideChat(
  id: string,
  threadId: string,
  anchorNodeId: NodeId,
  anchorQuote: string | null,
  now: number,
): SideChat {
  return {
    id,
    threadId,
    anchorNodeId,
    anchorQuote,
    nodes: {},
    rootIds: [],
    activeChildByParent: {},
    run: { status: "idle" },
    createdAt: now,
  };
}

export function deleteThreadFromState(state: AppState, threadId: string): ReduceResult {
  const thread = state.threads[threadId];
  if (thread === undefined) return { state, effects: [] };
  const effects: Effect[] = [];
  if (thread.run.status !== "idle") {
    effects.push({ type: "ABORT_RUN", threadId: thread.id, runId: thread.run.runId });
  }
  const nextSideChats: Record<string, SideChat> = { ...state.sideChats };
  for (const scId of thread.sideChatIds) {
    const sc = nextSideChats[scId];
    if (sc !== undefined && sc.run.status !== "idle") {
      effects.push({ type: "ABORT_SIDE_CHAT_RUN", sideChatId: sc.id, runId: sc.run.runId });
    }
    delete nextSideChats[scId];
  }
  const nextThreads: Record<string, Thread> = { ...state.threads };
  delete nextThreads[threadId];
  const nextOrder = state.threadOrder.filter((id) => id !== threadId);
  return {
    state: {
      ...state,
      threads: nextThreads,
      threadOrder: nextOrder,
      activeThreadId:
        state.activeThreadId === threadId ? (nextOrder[0] ?? null) : state.activeThreadId,
      sideChats: nextSideChats,
      seq: state.seq + 1,
    },
    effects,
  };
}

export function clearGateAndDrain(
  thread: Thread,
  gateId: GateId,
  nextIds: TurnIds | undefined,
  now: number,
): { readonly thread: Thread; readonly effects: readonly Effect[] } {
  const nextGates: Record<string, (typeof thread.pendingGates)[string]> = {
    ...thread.pendingGates,
  };
  delete nextGates[gateId];
  return maybeDrainQueue(
    {
      ...thread,
      pendingGates: nextGates,
      pendingGateOrder: thread.pendingGateOrder.filter((id) => id !== gateId),
    },
    nextIds,
    now,
  );
}

function sanitizeGraphForRestore<G extends RunnableGraph>(graph: G): G {
  const hasStreamingNodes = Object.values(graph.nodes).some((n) => n.status === "streaming");
  if (graph.run.status === "idle" && !hasStreamingNodes) return graph;
  const nextNodes: Record<NodeId, MessageNode> = { ...graph.nodes };
  if (graph.run.status !== "idle" && graph.run.assistantNode !== undefined) {
    nextNodes[graph.run.assistantNode.id] = graph.run.assistantNode;
  }
  for (const id of Object.keys(nextNodes)) {
    const node = nextNodes[id]!;
    if (node.status === "streaming") {
      nextNodes[id] = { ...node, status: "cancelled" };
    }
  }
  return {
    ...graph,
    nodes: nextNodes,
    run: { status: "idle" },
  };
}

function sanitizeThreadForRestore(thread: Thread): Thread {
  const sanitized = sanitizeGraphForRestore(thread);
  if (sanitized.pendingGateOrder.length === 0) return sanitized;
  return { ...sanitized, pendingGates: {}, pendingGateOrder: [] };
}

export function hydrateAppState(current: AppState, snapshot: AppState): ReduceResult {
  const effects: Effect[] = [];
  for (const t of Object.values(current.threads)) {
    if (t.run.status !== "idle") {
      effects.push({ type: "ABORT_RUN", threadId: t.id, runId: t.run.runId });
    }
  }
  for (const sc of Object.values(current.sideChats)) {
    if (sc.run.status !== "idle") {
      effects.push({ type: "ABORT_SIDE_CHAT_RUN", sideChatId: sc.id, runId: sc.run.runId });
    }
  }
  const threads: Record<string, Thread> = {};
  for (const id of snapshot.threadOrder) {
    const t = snapshot.threads[id];
    if (t !== undefined) {
      threads[id] = sanitizeThreadForRestore(t);
    }
  }
  const sideChats: Record<string, SideChat> = {};
  for (const [id, sc] of Object.entries(snapshot.sideChats)) {
    if (threads[sc.threadId] !== undefined) {
      sideChats[id] = sanitizeGraphForRestore(sc);
    }
  }
  const threadOrder = snapshot.threadOrder.filter((id) => threads[id] !== undefined);
  const activeThreadId =
    snapshot.activeThreadId !== null && threads[snapshot.activeThreadId] !== undefined
      ? snapshot.activeThreadId
      : (threadOrder[0] ?? null);
  return {
    state: {
      ...snapshot,
      threads,
      threadOrder,
      activeThreadId,
      sideChats,
      seq: Math.max(current.seq, snapshot.seq) + 1,
    },
    effects,
  };
}

export function restoreThreadToState(
  state: AppState,
  thread: Thread,
  sideChats: readonly SideChat[],
  index: number,
  select: boolean,
): ReduceResult {
  if (state.threads[thread.id] !== undefined) return { state, effects: [] };
  const cleanThread = sanitizeThreadForRestore(thread);
  const nextSideChats: Record<string, SideChat> = { ...state.sideChats };
  for (const sc of sideChats) {
    if (sc.threadId === cleanThread.id && nextSideChats[sc.id] === undefined) {
      nextSideChats[sc.id] = sanitizeGraphForRestore(sc);
    }
  }
  const clamped = Math.max(0, Math.min(index, state.threadOrder.length));
  const nextOrder = [
    ...state.threadOrder.slice(0, clamped),
    cleanThread.id,
    ...state.threadOrder.slice(clamped),
  ];
  return {
    state: {
      ...state,
      threads: { ...state.threads, [cleanThread.id]: cleanThread },
      threadOrder: nextOrder,
      activeThreadId:
        select || state.activeThreadId === null ? cleanThread.id : state.activeThreadId,
      sideChats: nextSideChats,
      seq: state.seq + 1,
    },
    effects: [],
  };
}
