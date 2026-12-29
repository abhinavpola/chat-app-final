import { expect, test } from "bun:test";
import { getNode } from "@chat/core/dag";
import { createInitialState, reduce } from "@chat/core/reducer";
import { ChatStore } from "@chat/core/store";
import { createViewSubscription } from "../src/view-subscription.ts";

function stream() {
  const created = reduce(createInitialState(), {
    type: "THREAD_CREATE",
    threadId: "t",
    title: "Test",
    adapterId: "test",
    modelId: "m",
    now: 0,
  });
  const { state } = reduce(created.state, {
    type: "MESSAGE_SUBMIT",
    threadId: "t",
    text: "Prompt",
    userNodeId: "u",
    assistantNodeId: "a",
    queueItemId: "q",
    runId: "r",
    now: 1,
  });
  const store = new ChatStore({ initialState: state });
  const append = (text: string) =>
    store.dispatch({
      type: "RUN_ITEM_UPSERT",
      threadId: "t",
      runId: "r",
      now: 2,
      upsert: { kind: "text", id: "out", mode: "append", text },
    });
  return { store, append };
}

test("stream bursts fan out once per frame, while stop flushes the latest state synchronously", () => {
  const { store, append } = stream();
  const pending = new Map<number, FrameRequestCallback>();
  let id = 0;
  const subscribe = createViewSubscription(store, {
    requestAnimationFrame(cb) {
      pending.set(++id, cb);
      return id;
    },
    cancelAnimationFrame(handle) {
      if (typeof handle === "number") pending.delete(handle);
    },
  });
  let raw = 0;
  store.subscribe(() => raw++);
  const seen: string[] = [];
  const leave = subscribe(() => {
    const node = getNode(store.getState().threads["t"]!, "a")!;
    const item = node.items["out"];
    if (item?.kind === "text") seen.push(`${node.status}:${item.text}`);
  });
  let other = 0;
  const unsubscribe = subscribe(() => other++);
  append("a");
  append("b");
  expect(raw).toBe(2);
  expect(pending.size).toBe(1);
  expect(seen).toEqual([]);
  unsubscribe();
  for (const cb of pending.values()) cb(16);
  pending.clear();
  expect(other).toBe(0);
  expect(seen).toEqual(["streaming:ab"]);
  append("c");
  store.dispatch({ type: "RUN_STOP", threadId: "t", now: 3 });
  expect(seen).toEqual(["streaming:ab", "cancelled:abc"]);
  expect(pending.size).toBe(0);
  leave();
});

test("without a frame clock the view stays synchronous and can detach and reattach", () => {
  const { store, append } = stream();
  const subscribe = createViewSubscription(store, null);
  let notifications = 0;
  const notify = () => notifications++;
  const leave = subscribe(notify);
  append("a");
  leave();
  append("b");
  const leaveAgain = subscribe(notify);
  append("c");
  leaveAgain();
  expect(notifications).toBe(2);
});
