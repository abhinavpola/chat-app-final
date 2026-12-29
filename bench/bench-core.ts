import { getActivePath, getNode, getSiblingInfo } from "../packages/core/src/dag.ts";
import { deserializeAppState, serializeAppState } from "../packages/core/src/persistence.ts";
import { createInitialState, reduce } from "../packages/core/src/reducer.ts";
import { ChatStore } from "../packages/core/src/store.ts";

function history(turns: number) {
  let state = reduce(createInitialState(), {
    type: "THREAD_CREATE",
    threadId: "t",
    title: "History",
    adapterId: "simulator",
    modelId: "m",
    now: 0,
  }).state;
  for (let i = 0; i < turns; i++) {
    state = reduce(state, {
      type: "MESSAGE_SUBMIT",
      threadId: "t",
      text: `Prompt ${i}`,
      userNodeId: `u${i}`,
      assistantNodeId: `a${i}`,
      queueItemId: `q${i}`,
      runId: "r",
      now: i,
    }).state;
    if (i + 1 < turns) {
      state = reduce(state, {
        type: "RUN_COMPLETE",
        threadId: "t",
        runId: "r",
        stopReason: "end_turn",
        now: i,
      }).state;
    }
  }
  return state;
}

function measure(label: string, run: () => number) {
  let checksum = 0;
  const samples: number[] = [];
  for (let i = -3; i < 11; i++) {
    const start = performance.now();
    let iterations = 0;
    do {
      checksum += run();
      iterations++;
    } while (performance.now() - start < 12);
    if (i >= 0) samples.push((performance.now() - start) / iterations);
  }
  if (!(checksum > 0)) throw new Error(`Invalid result: ${label}`);
  samples.sort((a, b) => a - b);
  console.log(JSON.stringify({ workload: label, medianMs: samples[5], p90Ms: samples[9] }));
}

console.log(`Bun ${Bun.version}, ${process.platform}/${process.arch}; time per operation`);
for (const turns of [10, 100, 500]) {
  const initialState = history(turns);
  const store = new ChatStore({ initialState });
  const json = serializeAppState(initialState);
  let now = turns;
  const append = () =>
    store.dispatch({
      type: "RUN_ITEM_UPSERT",
      threadId: "t",
      runId: "r",
      upsert: { kind: "text", id: "out", mode: "append", text: "word " },
      now: ++now,
    }).threads["t"]!;
  measure(`${turns} turns / dispatch`, () => append().updatedAt);
  // A fresh immutable snapshot per iteration, as observed by mounted message controllers.
  measure(`${turns} turns / dispatch + path + all sibling lookups`, () => {
    const thread = append();
    let count = 0;
    for (const node of getActivePath(thread)) count += getSiblingInfo(thread, node.id)!.total;
    if (count !== 2 * turns) throw new Error("Missing siblings");
    return count;
  });
  measure(`${turns} turns / deserialize + validate`, () => deserializeAppState(json)!.seq);
  const output = getNode(store.getState().threads["t"]!, `a${turns - 1}`)!.items["out"];
  if (output?.kind !== "text" || output.text.length !== (now - turns) * 5) {
    throw new Error("Lost stream deltas");
  }
}
