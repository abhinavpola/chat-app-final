import { getNode, isValidDag } from "../src/dag.ts";
import { createInitialState, reduce } from "../src/reducer.ts";
import type { AppState } from "../src/types.ts";

const THREAD_ID = "t1";
const MAX_STEPS = 2;

function makeBootState(): AppState {
  const s = reduce(createInitialState(), {
    type: "THREAD_CREATE",
    threadId: THREAD_ID,
    title: "TLA Thread",
    adapterId: "responses",
    modelId: "test",
    now: 0,
  }).state;
  return { ...s, seq: 0 };
}

// Normalize non-structural monotonic counters (seq, updatedAt) so TLC deduplicates
// semantically equivalent states and completes an exhaustive search cleanly.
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
let nextStep = 1;
let lateChunkLeaked = false;
let drainedBehindGate = false;

export const submit = () => {
  if (nextStep > MAX_STEPS) return;
  const k = nextStep;
  const res = reduce(state, {
    type: "MESSAGE_SUBMIT",
    threadId: THREAD_ID,
    text: `m${k}`,
    userNodeId: `u${k}`,
    assistantNodeId: `a${k}`,
    runId: `r${k}`,
    queueItemId: `q${k}`,
    now: 0,
  });
  state = normalize(res.state);
  nextStep = k + 1;
};

export const streamDelta = (runKey: "r1" | "r2") => {
  const before = state.threads[THREAD_ID];
  if (before === undefined) return;
  const wasRunningThis = before.run.status === "running" && before.run.runId === runKey;
  if (wasRunningThis) {
    const existing = getNode(before, before.run.assistantNodeId)?.items["txt"];
    if (existing !== undefined && existing.kind === "text" && existing.text.length >= 1) {
      return;
    }
  }
  const res = reduce(state, {
    type: "RUN_ITEM_UPSERT",
    threadId: THREAD_ID,
    runId: runKey,
    upsert: { kind: "text", id: "txt", mode: "append", text: "x" },
    now: 0,
  });
  if (!wasRunningThis && res.state !== state) {
    lateChunkLeaked = true;
  }
  state = normalize(res.state);
};

export const stopRun = () => {
  const before = state.threads[THREAD_ID];
  if (before === undefined || before.run.status !== "running") return;
  const res = reduce(state, {
    type: "RUN_STOP",
    threadId: THREAD_ID,
    now: 0,
  });
  state = normalize(res.state);
};

export const completeRun = (runKey: "r1" | "r2", stopReason: "end_turn" | "cancelled") => {
  const before = state.threads[THREAD_ID];
  if (before === undefined || before.run.status === "idle") return;
  const k = nextStep;
  const nextIds =
    k <= MAX_STEPS ? { userNodeId: `u${k}`, assistantNodeId: `a${k}`, runId: `r${k}` } : undefined;
  const res = reduce(state, {
    type: "RUN_COMPLETE",
    threadId: THREAD_ID,
    runId: runKey,
    stopReason,
    nextIds,
    now: 0,
  });
  const startedDrain = res.effects.some((e) => e.type === "START_RUN");
  if (startedDrain && before.pendingGateOrder.length > 0) {
    drainedBehindGate = true;
  }
  if (startedDrain) {
    nextStep = k + 1;
  }
  state = normalize(res.state);
};

export const openGate = () => {
  const before = state.threads[THREAD_ID];
  if (before === undefined || before.pendingGates["g1"] !== undefined) return;
  const res = reduce(state, {
    type: "GATE_OPEN",
    threadId: THREAD_ID,
    gate: {
      kind: "permission",
      id: "g1",
      sessionId: "s1",
      title: "Approve",
      description: "Run tool",
      options: [{ id: "allow", label: "Allow", kind: "allow_once" }],
      background: false,
    },
  });
  state = normalize(res.state);
};

export const resolveGate = () => {
  const before = state.threads[THREAD_ID];
  if (before === undefined || before.pendingGates["g1"] === undefined) return;
  const k = nextStep;
  const nextIds =
    k <= MAX_STEPS ? { userNodeId: `u${k}`, assistantNodeId: `a${k}`, runId: `r${k}` } : undefined;
  const res = reduce(state, {
    type: "GATE_RESOLVE",
    threadId: THREAD_ID,
    gateId: "g1",
    resolution: { kind: "permission", outcome: "selected", optionId: "allow" },
    nextIds,
    now: 0,
  });
  const startedDrain = res.effects.some((e) => e.type === "START_RUN");
  if (startedDrain) {
    nextStep = k + 1;
  }
  state = normalize(res.state);
};

export const editAndFork = () => {
  if (nextStep > MAX_STEPS) return;
  const t = state.threads[THREAD_ID];
  if (t === undefined || t.nodes["u1"] === undefined) return;
  const k = nextStep;
  const res = reduce(state, {
    type: "MESSAGE_EDIT_AND_FORK",
    threadId: THREAD_ID,
    targetNodeId: "u1",
    newText: `fork${k}`,
    newUserNodeId: `u${k}`,
    assistantNodeId: `a${k}`,
    runId: `r${k}`,
    now: 0,
  });
  if (res.state !== state) {
    state = normalize(res.state);
    nextStep = k + 1;
  }
};

export const replayFirst = () => {
  if (nextStep > MAX_STEPS) return;
  const t = state.threads[THREAD_ID];
  if (t === undefined || t.nodes["a1"] === undefined) return;
  const k = nextStep;
  const res = reduce(state, {
    type: "MESSAGE_REPLAY",
    threadId: THREAD_ID,
    targetNodeId: "a1",
    assistantNodeId: `a${k}`,
    runId: `r${k}`,
    now: 0,
  });
  if (res.state !== state) {
    state = normalize(res.state);
    nextStep = k + 1;
  }
};

export const noLateChunkLeak = () => !lateChunkLeaked;

export const queueNeverDrainsBehindGate = () => !drainedBehindGate;

export const dagValid = () => {
  const t = state.threads[THREAD_ID];
  return t !== undefined && isValidDag(t);
};

export const idleHasNoStreamingNodes = () => {
  const t = state.threads[THREAD_ID];
  if (t === undefined) return false;
  if (t.run.status !== "idle") return true;
  for (const id of Object.keys(t.nodes)) {
    const node = t.nodes[id];
    if (node !== undefined && node.status === "streaming") {
      return false;
    }
  }
  return true;
};

export const activeRunConsistent = () => {
  const t = state.threads[THREAD_ID];
  if (t === undefined) return false;
  if (t.run.status === "idle") return true;
  const userNode = getNode(t, t.run.userNodeId);
  const assistantNode = getNode(t, t.run.assistantNodeId);
  if (userNode === undefined || assistantNode === undefined) return false;
  if (assistantNode.parentId !== userNode.id) return false;
  if (t.run.status === "running") return assistantNode.status === "streaming";
  return assistantNode.status === "cancelled";
};
