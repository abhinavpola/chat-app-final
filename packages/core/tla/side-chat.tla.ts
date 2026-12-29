import { getNode, isValidDag } from "../src/dag.ts";
import { createInitialState, reduce } from "../src/reducer.ts";
import type { AppState } from "../src/types.ts";

const THREAD_ID = "t1";
const SC_ID = "sc1";
const MAX_SIDE_TURNS = 2;

function makeBootState(): AppState {
  let s = reduce(createInitialState(), {
    type: "THREAD_CREATE",
    threadId: THREAD_ID,
    title: "Parent",
    adapterId: "responses",
    modelId: "test",
    now: 0,
  }).state;
  s = reduce(s, {
    type: "MESSAGE_SUBMIT",
    threadId: THREAD_ID,
    text: "parent msg",
    userNodeId: "u1",
    assistantNodeId: "a1",
    runId: "r1",
    queueItemId: "q1",
    now: 0,
  }).state;
  s = reduce(s, {
    type: "RUN_COMPLETE",
    threadId: THREAD_ID,
    runId: "r1",
    stopReason: "end_turn",
    now: 0,
  }).state;
  return { ...s, seq: 0 };
}

function normalize(s: AppState): AppState {
  const t = s.threads[THREAD_ID];
  if (t === undefined) return { ...s, seq: 0 };
  return {
    ...s,
    seq: 0,
    threads: {
      ...s.threads,
      [THREAD_ID]: { ...t, updatedAt: 0 },
    },
  };
}

let state: AppState = makeBootState();
let nextTurn = 1;
let staleSideChunkLeaked = false;

export const openSideChat = () => {
  if (state.threads[THREAD_ID] === undefined) return;
  const res = reduce(state, {
    type: "SIDE_CHAT_OPEN",
    threadId: THREAD_ID,
    sideChatId: SC_ID,
    anchorNodeId: "a1",
    anchorQuote: "snippet",
    now: 0,
  });
  state = normalize(res.state);
};

export const closeSideChat = () => {
  if (state.threads[THREAD_ID] === undefined) return;
  const res = reduce(state, {
    type: "SIDE_CHAT_CLOSE",
    threadId: THREAD_ID,
  });
  state = normalize(res.state);
};

export const submitSide = () => {
  if (nextTurn > MAX_SIDE_TURNS) return;
  const sc = state.sideChats[SC_ID];
  if (sc === undefined || sc.run.status !== "idle") return;
  const k = nextTurn;
  const res = reduce(state, {
    type: "SIDE_CHAT_SUBMIT",
    sideChatId: SC_ID,
    text: `s${k}`,
    userNodeId: `su${k}`,
    assistantNodeId: `sa${k}`,
    runId: `sr${k}`,
    now: 0,
  });
  state = normalize(res.state);
  nextTurn = k + 1;
};

export const streamSide = (runKey: "sr1" | "sr2") => {
  const sc = state.sideChats[SC_ID];
  if (sc === undefined) return;
  const active = sc.run.status === "running" && sc.run.runId === runKey;
  if (active) {
    const existing = getNode(sc, sc.run.assistantNodeId)?.items["stxt"];
    if (existing !== undefined && existing.kind === "text" && existing.text.length >= 1) {
      return;
    }
  }
  const res = reduce(state, {
    type: "SIDE_CHAT_UPSERT",
    sideChatId: SC_ID,
    runId: runKey,
    upsert: { kind: "text", id: "stxt", mode: "append", text: "y" },
    now: 0,
  });
  if (!active && res.state !== state) {
    staleSideChunkLeaked = true;
  }
  state = normalize(res.state);
};

export const stopSide = () => {
  const sc = state.sideChats[SC_ID];
  if (sc === undefined || sc.run.status !== "running") return;
  state = normalize(reduce(state, { type: "SIDE_CHAT_STOP", sideChatId: SC_ID, now: 0 }).state);
};

export const completeSide = (runKey: "sr1" | "sr2", stopReason: "end_turn" | "cancelled") => {
  const sc = state.sideChats[SC_ID];
  if (sc === undefined || sc.run.status === "idle") return;
  state = normalize(
    reduce(state, {
      type: "SIDE_CHAT_COMPLETE",
      sideChatId: SC_ID,
      runId: runKey,
      stopReason,
      now: 0,
    }).state,
  );
};

export const deleteParentThread = () => {
  if (state.threads[THREAD_ID] === undefined) return;
  state = normalize(reduce(state, { type: "THREAD_DELETE", threadId: THREAD_ID }).state);
};

export const noStaleSideChunkLeak = () => !staleSideChunkLeaked;

export const noOrphanSideChats = () => {
  for (const id of Object.keys(state.sideChats)) {
    const sc = state.sideChats[id];
    if (sc === undefined) continue;
    const parent = state.threads[sc.threadId];
    if (parent === undefined || !parent.sideChatIds.includes(id)) return false;
    if (parent.nodes[sc.anchorNodeId] === undefined) return false;
  }
  return true;
};

export const parentThreadUntouched = () => {
  const t = state.threads[THREAD_ID];
  if (t === undefined) return true;
  return Object.keys(t.nodes).length === 2 && t.run.status === "idle";
};

export const sideChatDagValid = () => {
  const sc = state.sideChats[SC_ID];
  if (sc === undefined) return true;
  return isValidDag(sc);
};
