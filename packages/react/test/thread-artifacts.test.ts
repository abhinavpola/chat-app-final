import { expect, test } from "bun:test";
import { createInitialState, reduce } from "@chat/core/reducer";
import type { ItemUpsert } from "@chat/core/types";
import { selectArtifacts } from "../src/thread-artifacts.ts";

test("text preserves settled artifacts, while removal, replacement and branch changes invalidate them", () => {
  let state = reduce(createInitialState(), {
    type: "THREAD_CREATE",
    threadId: "t",
    title: "Session",
    adapterId: "a",
    modelId: "m",
    now: 0,
  }).state;
  function update(upsert: ItemUpsert) {
    state = reduce(state, {
      type: "RUN_ITEM_UPSERT",
      threadId: "t",
      runId: "r",
      now: 1,
      upsert,
    }).state;
    return selectArtifacts(state.threads["t"]);
  }
  for (let i = 0; i < 35; i++) {
    state = reduce(state, {
      type: "MESSAGE_SUBMIT",
      threadId: "t",
      userNodeId: `u${i}`,
      assistantNodeId: `a${i}`,
      runId: "r",
      queueItemId: "q",
      text: "go",
      now: i,
    }).state;
    if (i === 0) update({ kind: "terminal", id: "shell", outputDelta: "ok" });
    if (i < 34)
      state = reduce(state, {
        type: "RUN_COMPLETE",
        threadId: "t",
        runId: "r",
        stopReason: "end_turn",
        now: i,
      }).state;
  }
  update({ kind: "plan", id: "plan", format: "markdown", content: "build" });
  const withPatch = update({
    kind: "tool_call",
    id: "patch",
    appendContent: [
      { type: "diff", diff: { operation: "modify", path: "file.ts", patch: "+ added" } },
    ],
  });
  expect(withPatch.diffs[0]?.diff.path).toBe("file.ts");
  expect(update({ kind: "text", id: "out", mode: "append", text: "delta" })).toBe(withPatch);
  expect(update({ kind: "plan", id: "plan", remove: true }).plans).toHaveLength(0);
  expect(update({ kind: "tool_call", id: "patch", replaceContent: [] }).diffs).toHaveLength(0);
  expect(withPatch.plans).toHaveLength(1);
  const fork = reduce(state, {
    type: "MESSAGE_EDIT_AND_FORK",
    threadId: "t",
    targetNodeId: "u0",
    newUserNodeId: "fork",
    assistantNodeId: "new",
    runId: "r2",
    newText: "new",
    now: 40,
  }).state;
  expect(selectArtifacts(fork.threads["t"]).terminals).toHaveLength(0);
  expect(selectArtifacts(state.threads["t"]).terminals[0]?.output).toBe("ok");
});
