import { describe, expect, test } from "bun:test";
import type { AdapterEvent, AdapterRunRequest, ChatAdapter } from "../src/contracts.ts";
import { getActivePath } from "../src/dag.ts";
import { checkAppInvariants } from "../src/invariants.ts";
import { deserializeAppState, serializeAppState } from "../src/persistence.ts";
import { createInitialState, reduce } from "../src/reducer.ts";
import { ChatStore } from "../src/store.ts";

describe("ChatStore async runtime", () => {
  test("streams response, queues second message during run, and auto-drains on completion", async () => {
    const receivedPrompts: string[] = [];

    const mockAdapter: ChatAdapter = {
      id: "mock",
      name: "Mock",
      kind: "llm",
      async *run(req: AdapterRunRequest): AsyncIterable<AdapterEvent> {
        const last = req.messages[req.messages.length - 1];
        const textItem = last
          ? Object.values(last.items).find((i) => i.kind === "text")
          : undefined;
        const prompt = textItem?.kind === "text" ? textItem.text : "";
        receivedPrompts.push(prompt);

        await Bun.sleep(5);
        yield {
          type: "item_upsert",
          upsert: { kind: "text", id: "out", mode: "append", text: `Reply to: ${prompt}` },
        };
        yield { type: "complete", stopReason: "end_turn" };
      },
    };

    const store = new ChatStore({ adapters: [mockAdapter] });
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "Demo",
      adapterId: "mock",
      modelId: "m1",
      now: 1,
    });

    // Submit first message -> starts running
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "first",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 2,
    });

    // Submit second while first is running -> queued
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "second",
      userNodeId: "u2",
      assistantNodeId: "a2",
      runId: "r2",
      queueItemId: "q2",
      now: 3,
    });

    expect(store.getState().threads["t1"]?.queue.length).toBe(1);

    // Wait for both turns to finish
    await Bun.sleep(40);

    const thread = store.getState().threads["t1"]!;
    expect(thread.run.status).toBe("idle");
    expect(thread.queue.length).toBe(0);
    expect(receivedPrompts).toEqual(["first", "second"]);

    const path = getActivePath(thread);
    expect(path.length).toBe(4);
    expect(path[1]?.items["out"]).toEqual({ kind: "text", id: "out", text: "Reply to: first" });
    expect(path[3]?.items["out"]).toEqual({ kind: "text", id: "out", text: "Reply to: second" });
  });

  test("stop cancels active stream and ignores late chunks", async () => {
    const mockAdapter: ChatAdapter = {
      id: "slow",
      name: "Slow",
      kind: "llm",
      async *run(req: AdapterRunRequest): AsyncIterable<AdapterEvent> {
        yield {
          type: "item_upsert",
          upsert: { kind: "text", id: "out", mode: "append", text: "part1" },
        };
        await Bun.sleep(25);
        // Even if an adapter ignores req.signal and yields more, the reducer drops it!
        yield {
          type: "item_upsert",
          upsert: { kind: "text", id: "out", mode: "append", text: "_SHOULD_NOT_APPEAR" },
        };
        yield {
          type: "complete",
          stopReason: req.signal.aborted ? "cancelled" : "end_turn",
        };
      },
    };

    const store = new ChatStore({ adapters: [mockAdapter] });
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "Stop",
      adapterId: "slow",
      modelId: "m1",
      now: 1,
    });
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "go",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 2,
    });

    await Bun.sleep(5);
    store.dispatch({ type: "RUN_STOP", threadId: "t1", now: 3 });

    await Bun.sleep(40);
    const thread = store.getState().threads["t1"]!;
    expect(thread.run.status).toBe("idle");
    expect(thread.nodes["a1"]?.status).toBe("cancelled");
    expect(thread.nodes["a1"]?.items["out"]).toEqual({ kind: "text", id: "out", text: "part1" });
  });

  test("typia persistence round-trips valid AppState and rejects corrupt JSON", () => {
    const store = new ChatStore();
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "Persisted",
      adapterId: "openrouter",
      modelId: "gpt-5",
      now: 1,
    });

    const json = serializeAppState(store.getState());
    const restored = deserializeAppState(json);
    expect(restored).toEqual(store.getState());

    expect(deserializeAppState("{not json")).toBeNull();
    expect(deserializeAppState('{"threads":{}}')).toBeNull();
  });

  test("STATE_HYDRATE restores full DAG and sanitizes interrupted streaming runs", () => {
    let s = reduce(createInitialState(), {
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "Hydrated thread",
      adapterId: "mock",
      modelId: "m1",
      now: 1,
    }).state;
    s = reduce(s, {
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "hello",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 2,
    }).state;
    const saved = deserializeAppState(serializeAppState(s))!;
    expect(saved.threads["t1"]?.run.status).toBe("running");

    const target = new ChatStore();
    target.dispatch({ type: "STATE_HYDRATE", snapshot: saved });
    const hydrated = target.getState();
    expect(checkAppInvariants(hydrated)).toEqual([]);
    expect(hydrated.threads["t1"]?.title).toBe("Hydrated thread");
    expect(hydrated.threads["t1"]?.run.status).toBe("idle");
    expect(hydrated.threads["t1"]?.nodes["a1"]?.status).toBe("cancelled");
  });

  test("THREAD_RESTORE restores deleted thread, side chats, and original position", () => {
    const store = new ChatStore();
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "First",
      adapterId: "mock",
      modelId: "m1",
      now: 1,
    });
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: "t2",
      title: "Second",
      adapterId: "mock",
      modelId: "m1",
      now: 2,
    });
    const before = store.getState();
    const deletedThread = before.threads["t1"]!;
    const idx = before.threadOrder.indexOf("t1");

    store.dispatch({ type: "THREAD_DELETE", threadId: "t1" });
    expect(store.getState().threads["t1"]).toBeUndefined();

    store.dispatch({
      type: "THREAD_RESTORE",
      thread: deletedThread,
      sideChats: [],
      index: idx,
      select: true,
    });
    expect(checkAppInvariants(store.getState())).toEqual([]);
    expect(store.getState().threadOrder).toEqual(["t2", "t1"]);
    expect(store.getState().activeThreadId).toBe("t1");
  });
});
