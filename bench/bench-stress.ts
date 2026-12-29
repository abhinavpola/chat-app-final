import { fullGC, heapSize, heapStats, memoryUsage } from "bun:jsc";
import type { ChatAdapter } from "../packages/core/src/contracts.ts";
import { getNode } from "../packages/core/src/dag.ts";
import { checkAppInvariants } from "../packages/core/src/invariants.ts";
import { reduce } from "../packages/core/src/reducer.ts";
import { ChatStore } from "../packages/core/src/store.ts";
import { selectArtifacts } from "../packages/react/src/thread-artifacts.ts";
import { makeHistory } from "../tools/llm-simulator/src/perf-history.ts";

const mib = (bytes: number) => +(bytes / 1048576).toFixed(2);
const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const submit = (threadId: string) => ({
  type: "MESSAGE_SUBMIT" as const,
  threadId,
  text: "Stream",
  userNodeId: "prompt",
  assistantNodeId: "answer",
  runId: `run-${threadId}`,
  queueItemId: "q",
  now: 1,
});

function allocations() {
  // Process allocator, not a count of JS objects. Not present on older Bun versions.
  const stats = heapStats() as ReturnType<typeof heapStats> & {
    mimalloc?: { allocated: { total: number } };
  };
  return stats.mimalloc?.allocated.total;
}

function longSession() {
  const initialState = reduce(makeHistory(5000), submit("t0")).state;
  const store = new ChatStore({ initialState });
  let seq = 0;
  const append = () =>
    store.dispatch({
      type: "RUN_ITEM_UPSERT",
      threadId: "t0",
      runId: "run-t0",
      now: ++seq,
      upsert: { kind: "text", id: "text", mode: "append", text: "token " },
    }).threads["t0"]!;
  for (let i = 0; i < 100; i++) append();
  fullGC();
  const initialHeap = heapSize();
  const retained = [];
  const times = [];
  const gc = [];
  const selection = [];
  const allocated = allocations();
  for (let round = 0; round < 7; round++) {
    const start = performance.now();
    for (let i = 0; i < 1000; i++) append();
    times.push(performance.now() - start);
    const scan = performance.now();
    for (let i = 0; i < 30; i++) {
      const thread = append();
      const { toolCalls, diffs } = selectArtifacts(thread);
      if (toolCalls.length || diffs.length) throw new Error("Unexpected tools");
    }
    selection.push((performance.now() - scan) / 30);
    const before = performance.now();
    fullGC();
    gc.push(performance.now() - before);
    retained.push(mib(heapSize() - initialHeap));
  }
  const finalAllocated = allocations();
  const item = getNode(store.getState().threads["t0"]!, "answer")!.items["text"];
  if (item?.kind !== "text" || item.text !== "token ".repeat(seq)) throw new Error("Lost text");
  console.log(
    JSON.stringify({
      workload: "history-10000",
      append1000Ms: median(times),
      appendAndSelectMs: median(selection),
      forcedGcMs: median(gc),
      retainedMiB: retained,
      peakProcessMiB: mib(memoryUsage().peak),
      allocatorMiB:
        allocated !== undefined && finalAllocated !== undefined
          ? mib(finalAllocated - allocated)
          : null,
    }),
  );
}

async function concurrent(count: number) {
  const initialState = makeHistory(20, count);
  const chunks = 250;
  let active = 0;
  let peak = 0;
  const adapter: ChatAdapter = {
    id: "perf",
    name: "Perf",
    kind: "llm",
    async *run({ threadId }) {
      peak = Math.max(peak, ++active);
      for (let i = 0; i < chunks; i++) {
        yield {
          type: "item_upsert",
          upsert: { kind: "text", id: "out", mode: "append", text: threadId },
        };
      }
      active--;
      yield { type: "complete", stopReason: "end_turn" };
    },
  };
  const times = [];
  for (let round = 0; round < 6; round++) {
    const store = new ChatStore({ initialState, adapters: [adapter] });
    let completed = 0;
    let changes = 0;
    let visible = store.getState().threads["t0"];
    const done = Promise.withResolvers<void>();
    store.subscribe((state, event) => {
      if (visible !== state.threads["t0"]) {
        changes++;
        visible = state.threads["t0"];
      }
      if (event.type === "RUN_ERROR") done.reject(new Error(event.message));
      if (event.type === "RUN_COMPLETE" && ++completed === count) done.resolve();
    });
    const start = performance.now();
    for (const id of initialState.threadOrder) store.dispatch(submit(id));
    await done.promise;
    if (round) times.push(performance.now() - start);
    if (peak !== count || changes !== chunks + 2 || checkAppInvariants(store.getState()).length) {
      throw new Error("Concurrent state mismatch");
    }
    for (const t of Object.values(store.getState().threads)) {
      const out = t.nodes["answer"]!.items["out"];
      if (out?.kind !== "text" || out.text !== t.id.repeat(chunks))
        throw new Error("Crossed streams");
    }
  }
  console.log(
    JSON.stringify({
      workload: `agents-${count}`,
      peak,
      deltas: count * chunks,
      elapsedMs: median(times),
    }),
  );
}

longSession();
for (const count of [10, 50, 100]) await concurrent(count);
