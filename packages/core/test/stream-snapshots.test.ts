import { expect, test } from "bun:test";
import { getActiveNodeIds, getActivePath, getChildrenOf, getNode } from "../src/dag.ts";
import { deserializeAppState, serializeAppState } from "../src/persistence.ts";
import { createInitialState, reduce } from "../src/reducer.ts";

test("large stream snapshots keep old content, enumeration, persistence and replay consistent", () => {
  let state = reduce(createInitialState(), {
    type: "THREAD_CREATE",
    threadId: "t",
    title: "History",
    adapterId: "a",
    modelId: "m",
    now: 0,
  }).state;
  for (let i = 0; i < 40; i++) {
    state = reduce(state, {
      type: "MESSAGE_SUBMIT",
      threadId: "t",
      userNodeId: `u${i}`,
      assistantNodeId: `a${i}`,
      runId: "r",
      queueItemId: "q",
      text: "Prompt",
      now: i,
    }).state;
    if (i < 39)
      state = reduce(state, {
        type: "RUN_COMPLETE",
        threadId: "t",
        runId: "r",
        stopReason: "end_turn",
        now: i,
      }).state;
  }
  const first = reduce(state, {
    type: "RUN_ITEM_UPSERT",
    threadId: "t",
    runId: "r",
    now: 40,
    upsert: { kind: "text", id: "text", mode: "append", text: "first" },
  }).state;
  const before = first.threads["t"]!;
  const second = reduce(first, {
    type: "RUN_ITEM_UPSERT",
    threadId: "t",
    runId: "r",
    now: 41,
    upsert: { kind: "text", id: "text", mode: "append", text: " second" },
  }).state;
  const after = second.threads["t"]!;
  expect(getActiveNodeIds(before)).toBe(getActiveNodeIds(after));
  expect(getActivePath(before).at(-1)?.items["text"]).toMatchObject({ text: "first" });
  expect(getActivePath(after).at(-1)?.items["text"]).toMatchObject({ text: "first second" });
  expect(after.nodes).toBe(before.nodes);
  expect(Object.keys(after.nodes)).toEqual(Object.keys(state.threads["t"]!.nodes));
  const cloned = structuredClone(second);
  expect(getNode(cloned.threads["t"]!, "a39")?.items["text"]).toMatchObject({
    text: "first second",
  });
  const roundTripped = deserializeAppState(serializeAppState(second));
  expect(roundTripped).not.toBeNull();
  expect(roundTripped!.threads["t"]!.nodes["a39"]?.items["text"]).toMatchObject({
    text: "first second",
  });
  expect(getActivePath(roundTripped!.threads["t"]!)).toEqual(getActivePath(after));
  const replay = reduce(second, {
    type: "MESSAGE_REPLAY",
    threadId: "t",
    targetNodeId: "a39",
    assistantNodeId: "retry",
    runId: "next",
    now: 42,
  }).state.threads["t"]!;
  expect(getChildrenOf(replay, "u39")).toEqual(["a39", "retry"]);
  expect(replay.nodes["a39"]?.items["text"]).toMatchObject({ text: "first second" });
  expect(replay.nodes["a39"]?.status).toBe("cancelled");
  expect(getNode(after, "a39")?.status).toBe("streaming");
});
