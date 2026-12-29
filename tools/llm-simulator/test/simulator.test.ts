import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createOpenAIResponsesAdapter } from "@chat/adapter-responses";
import { ChatStore } from "@chat/core/store";
import { startSimulatorServer, type StartedSimulatorServer } from "../src/simulator-server.ts";

let sim: StartedSimulatorServer;

beforeAll(() => {
  sim = startSimulatorServer({ port: 0, defaults: { ttftMs: 5, tokensPerSec: 400 } });
});

afterAll(() => {
  sim.stop();
});

async function waitForIdle(store: ChatStore, threadId: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const t = store.getState().threads[threadId];
    if (t !== undefined && t.run.status === "idle") return;
    await Bun.sleep(15);
  }
  throw new Error(`Timed out waiting for thread ${threadId} to reach idle`);
}

function createSimStore(): { readonly store: ChatStore; readonly threadId: string } {
  const store = new ChatStore({
    adapters: [
      createOpenAIResponsesAdapter({
        id: "sim",
        name: "Simulator",
        baseUrl: sim.responsesUrl,
        getApiKey: () => "sim-key",
      }),
    ],
  });
  const threadId = "t_sim";
  store.dispatch({
    type: "THREAD_CREATE",
    threadId,
    title: "Sim test",
    adapterId: "sim",
    modelId: "lorem",
    now: 1,
  });
  return { store, threadId };
}

describe("@chat/llm-simulator (Bun.serve Responses SSE)", () => {
  test("streams reasoning, tool calls, citations, usage, and markdown via prompt /sim directive", async () => {
    const { store, threadId } = createSimStore();
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId,
      text: "/sim preset=tools ttft=5 tps=500 seed=7",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 10,
    });
    await waitForIdle(store, threadId);

    const thread = store.getState().threads[threadId]!;
    const assistant = thread.nodes["a1"]!;
    expect(assistant.status).toBe("complete");

    const kinds = assistant.itemOrder.map((id) => assistant.items[id]?.kind);
    expect(kinds).toContain("reasoning");
    expect(kinds).toContain("tool_call");
    expect(kinds).toContain("text");
    expect(kinds).toContain("citation");
    expect(thread.usage.usedTokens).toBeGreaterThan(0);
  });

  test("handles stuttering + split SSE frames cleanly without corrupting tokens", async () => {
    const { store, threadId } = createSimStore();
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId,
      text: "/sim preset=stutter ttft=5 tps=400 stutter=0.3 stuttermin=5 stuttermax=15 splitsse=true paragraphs=2",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 10,
    });
    await waitForIdle(store, threadId);

    const assistant = store.getState().threads[threadId]!.nodes["a1"]!;
    expect(assistant.status).toBe("complete");
    const textItem = Object.values(assistant.items).find((i) => i.kind === "text");
    expect(textItem?.kind === "text" && textItem.text).toContain("Simulated Response (stutter)");
    expect(textItem?.kind === "text" && textItem.text).toContain("Lorem ipsum");
  });

  test("supports live POST /_sim/config overrides for http-error and stream-error", async () => {
    const setRes = await fetch(`${sim.url}/_sim/config`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preset: "http-error", httpStatus: 429 }),
    });
    expect(setRes.status).toBe(200);

    const { store, threadId } = createSimStore();
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId,
      text: "hello",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 10,
    });
    await waitForIdle(store, threadId);

    const errNode = store.getState().threads[threadId]!.nodes["a1"]!;
    expect(errNode.status).toBe("error");
    expect(errNode.errorMessage).toContain("429");

    // Reset defaults and verify mid-stream failure
    await fetch(`${sim.url}/_sim/config`, { method: "DELETE" });
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId,
      text: "/sim preset=stream-error ttft=5 tps=500 failafter=4",
      userNodeId: "u2",
      assistantNodeId: "a2",
      runId: "r2",
      queueItemId: "q2",
      now: 20,
    });
    await waitForIdle(store, threadId);

    const streamErrNode = store.getState().threads[threadId]!.nodes["a2"]!;
    expect(streamErrNode.status).toBe("error");
    expect(streamErrNode.errorMessage).toContain("Simulated mid-stream failure");
  });
});
