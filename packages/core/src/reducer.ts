import { getActiveTipId, parentKey } from "./dag.ts";
import type { AppEvent, Effect, ReduceResult } from "./events.ts";
import {
  abortActiveThreadRun,
  appendTurnToGraph,
  clearGateAndDrain,
  createEmptySideChat,
  createEmptyThread,
  deleteThreadFromState,
  finishGraphRun,
  hydrateAppState,
  makeMessageNode,
  maybeDrainQueue,
  restoreThreadToState,
  startThreadTurn,
  stopGraphRun,
  upsertGraphRunItem,
} from "./graph-transitions.ts";
import type { AppState, MessageNode, SideChat, Thread } from "./types.ts";

export function createInitialState(): AppState {
  return {
    threads: {},
    threadOrder: [],
    activeThreadId: null,
    sideChats: {},
    rightPanel: { open: false, activePanelId: null, payload: null },
    seq: 0,
  };
}

function noop(state: AppState): ReduceResult {
  return { state, effects: [] };
}

function withThread(
  state: AppState,
  thread: Thread,
  effects: readonly Effect[] = [],
): ReduceResult {
  return {
    state: { ...state, threads: { ...state.threads, [thread.id]: thread }, seq: state.seq + 1 },
    effects,
  };
}

function mapThread(
  state: AppState,
  threadId: string,
  fn: (thread: Thread) => Thread | null,
): ReduceResult {
  const thread = state.threads[threadId];
  if (thread === undefined) return noop(state);
  const next = fn(thread);
  return next === null ? noop(state) : withThread(state, next);
}

function withSideChat(
  state: AppState,
  sideChat: SideChat,
  effects: readonly Effect[] = [],
): ReduceResult {
  return {
    state: {
      ...state,
      sideChats: { ...state.sideChats, [sideChat.id]: sideChat },
      seq: state.seq + 1,
    },
    effects,
  };
}

export function reduce(state: AppState, event: AppEvent): ReduceResult {
  switch (event.type) {
    case "THREAD_CREATE": {
      if (state.threads[event.threadId] !== undefined) return noop(state);
      const thread = createEmptyThread(
        event.threadId,
        event.title,
        event.adapterId,
        event.modelId,
        event.now,
      );
      return {
        state: {
          ...state,
          threads: { ...state.threads, [thread.id]: thread },
          threadOrder: [thread.id, ...state.threadOrder],
          activeThreadId: thread.id,
          seq: state.seq + 1,
        },
        effects: [],
      };
    }

    case "THREAD_SELECT":
      return state.threads[event.threadId] === undefined
        ? noop(state)
        : { state: { ...state, activeThreadId: event.threadId, seq: state.seq + 1 }, effects: [] };

    case "THREAD_RENAME":
      return mapThread(state, event.threadId, (t) => ({
        ...t,
        title: event.title,
        updatedAt: event.now,
      }));

    case "THREAD_SET_EXTERNAL_SESSION":
      return mapThread(state, event.threadId, (t) => ({
        ...t,
        externalSessionId: event.externalSessionId,
      }));

    case "THREAD_SET_MODEL":
      return mapThread(state, event.threadId, (t) => ({
        ...t,
        adapterId: event.adapterId,
        modelId: event.modelId,
      }));

    case "THREAD_DELETE":
      return deleteThreadFromState(state, event.threadId);

    case "THREAD_RESTORE":
      return restoreThreadToState(
        state,
        event.thread,
        event.sideChats,
        event.index,
        event.select ?? true,
      );

    case "STATE_HYDRATE":
      return hydrateAppState(state, event.snapshot);

    case "MESSAGE_SUBMIT": {
      const thread = state.threads[event.threadId];
      if (thread === undefined) return noop(state);
      const attachments = event.attachments ?? [];
      if (thread.run.status !== "idle" || thread.pendingGateOrder.length > 0) {
        return withThread(state, {
          ...thread,
          queue: [
            ...thread.queue,
            { id: event.queueItemId, text: event.text, attachments, createdAt: event.now },
          ],
          updatedAt: event.now,
        });
      }
      if (
        thread.nodes[event.userNodeId] !== undefined ||
        thread.nodes[event.assistantNodeId] !== undefined
      ) {
        return noop(state);
      }
      const started = startThreadTurn(
        thread,
        getActiveTipId(thread),
        {
          userNodeId: event.userNodeId,
          assistantNodeId: event.assistantNodeId,
          runId: event.runId,
        },
        event.text,
        attachments,
        event.now,
      );
      const autoTitle =
        thread.rootIds.length === 0 && thread.title.toLowerCase() === "new chat"
          ? event.text.trim().slice(0, 48) || thread.title
          : started.thread.title;
      return withThread(state, { ...started.thread, title: autoTitle }, [started.effect]);
    }

    case "QUEUE_REMOVE":
      return mapThread(state, event.threadId, (t) => ({
        ...t,
        queue: t.queue.filter((item) => item.id !== event.queueItemId),
      }));

    case "QUEUE_EDIT":
      return mapThread(state, event.threadId, (t) => ({
        ...t,
        queue: t.queue.map((item) =>
          item.id === event.queueItemId ? { ...item, text: event.text } : item,
        ),
      }));

    case "QUEUE_CLEAR":
      return mapThread(state, event.threadId, (t) =>
        t.queue.length === 0 ? null : { ...t, queue: [] },
      );

    case "MESSAGE_EDIT_AND_FORK": {
      const thread = state.threads[event.threadId];
      if (thread === undefined || thread.pendingGateOrder.length > 0) return noop(state);
      const target = thread.nodes[event.targetNodeId];
      if (
        target === undefined ||
        target.role !== "user" ||
        thread.nodes[event.newUserNodeId] !== undefined ||
        thread.nodes[event.assistantNodeId] !== undefined
      ) {
        return noop(state);
      }
      const aborted = abortActiveThreadRun(thread);
      const started = startThreadTurn(
        aborted.thread,
        target.parentId,
        {
          userNodeId: event.newUserNodeId,
          assistantNodeId: event.assistantNodeId,
          runId: event.runId,
        },
        event.newText,
        event.attachments ?? [],
        event.now,
      );
      return withThread(state, started.thread, [...aborted.effects, started.effect]);
    }

    case "MESSAGE_REPLAY": {
      const thread = state.threads[event.threadId];
      if (thread === undefined || thread.pendingGateOrder.length > 0) return noop(state);
      const target = thread.nodes[event.targetNodeId];
      if (target === undefined) return noop(state);
      const userParentId = target.role === "assistant" ? target.parentId : target.id;
      if (
        userParentId === null ||
        thread.nodes[userParentId]?.role !== "user" ||
        thread.nodes[event.assistantNodeId] !== undefined
      ) {
        return noop(state);
      }
      const aborted = abortActiveThreadRun(thread);
      const nextThread: Thread = {
        ...aborted.thread,
        nodes: {
          ...aborted.thread.nodes,
          [event.assistantNodeId]: makeMessageNode(
            event.assistantNodeId,
            userParentId,
            "assistant",
            "streaming",
            event.now,
          ),
        },
        activeChildByParent: {
          ...aborted.thread.activeChildByParent,
          [userParentId]: event.assistantNodeId,
        },
        run: {
          status: "running",
          runId: event.runId,
          userNodeId: userParentId,
          assistantNodeId: event.assistantNodeId,
        },
        updatedAt: event.now,
      };
      return withThread(state, nextThread, [
        ...aborted.effects,
        {
          type: "START_RUN",
          threadId: thread.id,
          runId: event.runId,
          userNodeId: userParentId,
          assistantNodeId: event.assistantNodeId,
        },
      ]);
    }

    case "BRANCH_SWITCH":
      return mapThread(state, event.threadId, (t) => {
        const child = t.nodes[event.childId];
        if (
          child === undefined ||
          child.parentId !== event.parentId ||
          (event.parentId !== null && t.nodes[event.parentId] === undefined)
        ) {
          return null;
        }
        return {
          ...t,
          activeChildByParent: {
            ...t.activeChildByParent,
            [parentKey(event.parentId)]: event.childId,
          },
        };
      });

    case "RUN_ITEM_UPSERT":
      return mapThread(state, event.threadId, (t) => {
        const next = upsertGraphRunItem(t, event.runId, event.upsert, event.externalMessageId);
        return next === null ? null : { ...next, updatedAt: event.now };
      });

    case "RUN_STOP": {
      const thread = state.threads[event.threadId];
      const stopped = thread === undefined ? null : stopGraphRun(thread);
      return stopped === null
        ? noop(state)
        : withThread(state, { ...stopped.graph, updatedAt: event.now }, [
            { type: "ABORT_RUN", threadId: stopped.graph.id, runId: stopped.runId },
          ]);
    }

    case "RUN_COMPLETE": {
      const thread = state.threads[event.threadId];
      if (thread === undefined) return noop(state);
      const finalStatus: MessageNode["status"] =
        event.stopReason === "cancelled" || thread.run.status === "cancelling"
          ? "cancelled"
          : "complete";
      const finished = finishGraphRun(thread, event.runId, finalStatus);
      if (finished === null) return noop(state);
      const idleThread: Thread = { ...finished, updatedAt: event.now };
      const drained =
        finalStatus === "cancelled"
          ? { thread: idleThread, effects: [] as readonly Effect[] }
          : maybeDrainQueue(idleThread, event.nextIds, event.now);
      return withThread(state, drained.thread, drained.effects);
    }

    case "RUN_ERROR":
      return mapThread(state, event.threadId, (t) => {
        const finished = finishGraphRun(t, event.runId, "error", event.message);
        return finished === null ? null : { ...finished, updatedAt: event.now };
      });

    case "GATE_OPEN":
      return mapThread(state, event.threadId, (t) =>
        t.pendingGates[event.gate.id] !== undefined
          ? null
          : {
              ...t,
              pendingGates: { ...t.pendingGates, [event.gate.id]: event.gate },
              pendingGateOrder: [...t.pendingGateOrder, event.gate.id],
            },
      );

    case "GATE_RESOLVE": {
      const thread = state.threads[event.threadId];
      if (thread === undefined || thread.pendingGates[event.gateId] === undefined)
        return noop(state);
      const drained = clearGateAndDrain(thread, event.gateId, event.nextIds, event.now);
      return withThread(state, drained.thread, [
        {
          type: "ANSWER_GATE",
          threadId: thread.id,
          gateId: event.gateId,
          resolution: event.resolution,
        },
        ...drained.effects,
      ]);
    }

    case "GATE_CANCELLED_BY_AGENT": {
      const thread = state.threads[event.threadId];
      if (thread === undefined || thread.pendingGates[event.gateId] === undefined)
        return noop(state);
      const drained = clearGateAndDrain(thread, event.gateId, event.nextIds, event.now);
      return withThread(state, drained.thread, drained.effects);
    }

    case "USAGE_PATCH":
      return mapThread(state, event.threadId, (t) => ({
        ...t,
        usage: {
          usedTokens: event.usedTokens === undefined ? t.usage.usedTokens : event.usedTokens,
          contextSize: event.contextSize === undefined ? t.usage.contextSize : event.contextSize,
          costUsd: event.costUsd === undefined ? t.usage.costUsd : event.costUsd,
        },
      }));

    case "SIDE_CHAT_OPEN": {
      const thread = state.threads[event.threadId];
      if (thread === undefined || thread.nodes[event.anchorNodeId] === undefined)
        return noop(state);
      const existing = state.sideChats[event.sideChatId];
      if (existing !== undefined) {
        return existing.threadId === event.threadId
          ? withThread(state, { ...thread, activeSideChatId: existing.id })
          : noop(state);
      }
      const sideChat = createEmptySideChat(
        event.sideChatId,
        event.threadId,
        event.anchorNodeId,
        event.anchorQuote ?? null,
        event.now,
      );
      return {
        state: {
          ...state,
          threads: {
            ...state.threads,
            [thread.id]: {
              ...thread,
              sideChatIds: [...thread.sideChatIds, sideChat.id],
              activeSideChatId: sideChat.id,
            },
          },
          sideChats: { ...state.sideChats, [sideChat.id]: sideChat },
          seq: state.seq + 1,
        },
        effects: [],
      };
    }

    case "SIDE_CHAT_CLOSE":
      return mapThread(state, event.threadId, (t) =>
        t.activeSideChatId === null ? null : { ...t, activeSideChatId: null },
      );

    case "SIDE_CHAT_SUBMIT": {
      const sc = state.sideChats[event.sideChatId];
      if (
        sc === undefined ||
        sc.run.status !== "idle" ||
        sc.nodes[event.userNodeId] !== undefined ||
        sc.nodes[event.assistantNodeId] !== undefined
      ) {
        return noop(state);
      }
      const nextSc = appendTurnToGraph(
        sc,
        getActiveTipId(sc),
        {
          userNodeId: event.userNodeId,
          assistantNodeId: event.assistantNodeId,
          runId: event.runId,
        },
        event.text,
        [],
        event.now,
      );
      return withSideChat(state, nextSc, [
        {
          type: "START_SIDE_CHAT_RUN",
          sideChatId: sc.id,
          threadId: sc.threadId,
          anchorNodeId: sc.anchorNodeId,
          runId: event.runId,
          userNodeId: event.userNodeId,
          assistantNodeId: event.assistantNodeId,
        },
      ]);
    }

    case "SIDE_CHAT_UPSERT": {
      const sc = state.sideChats[event.sideChatId];
      const next = sc === undefined ? null : upsertGraphRunItem(sc, event.runId, event.upsert);
      return next === null ? noop(state) : withSideChat(state, next);
    }

    case "SIDE_CHAT_STOP": {
      const sc = state.sideChats[event.sideChatId];
      const stopped = sc === undefined ? null : stopGraphRun(sc);
      return stopped === null
        ? noop(state)
        : withSideChat(state, stopped.graph, [
            { type: "ABORT_SIDE_CHAT_RUN", sideChatId: stopped.graph.id, runId: stopped.runId },
          ]);
    }

    case "SIDE_CHAT_COMPLETE": {
      const sc = state.sideChats[event.sideChatId];
      if (sc === undefined) return noop(state);
      const status: MessageNode["status"] =
        event.stopReason === "error"
          ? "error"
          : event.stopReason === "cancelled" || sc.run.status === "cancelling"
            ? "cancelled"
            : "complete";
      const finished = finishGraphRun(sc, event.runId, status, event.errorMessage ?? null);
      return finished === null ? noop(state) : withSideChat(state, finished);
    }

    case "PANEL_OPEN":
      return {
        state: {
          ...state,
          rightPanel: { open: true, activePanelId: event.panelId, payload: event.payload ?? null },
          seq: state.seq + 1,
        },
        effects: [],
      };

    case "PANEL_CLOSE":
      return {
        state: { ...state, rightPanel: { ...state.rightPanel, open: false }, seq: state.seq + 1 },
        effects: [],
      };

    default: {
      event satisfies never;
      return noop(state);
    }
  }
}

export function replayEvents(events: readonly AppEvent[]): AppState {
  let current = createInitialState();
  for (const event of events) {
    current = reduce(current, event).state;
  }
  return current;
}
