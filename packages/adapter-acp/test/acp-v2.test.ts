import { describe, expect, test } from "bun:test";
import * as acp from "@agentclientprotocol/sdk/experimental/v2/unstable";
import { getActivePath } from "@chat/core/dag";
import { ChatStore } from "@chat/core/store";
import { createAcpV2Adapter } from "../src/acp-v2-adapter.ts";

const SAMPLE_GIT_PATCH = `--- a/app.ts
+++ b/app.ts
@@ -1 +1 @@
-const x = 1;
+const x = 2;
`;

function buildMockAcpV2Agent() {
  let lastPermissionOutcome: acp.RequestPermissionOutcome | null = null;
  let lastElicitationResponse: acp.CreateElicitationResponse | null = null;
  const cancelledSessions: string[] = [];
  const activeTurnAborts = new Map<string, AbortController>();

  const app = acp.agent({ name: "mock-v2-agent" });

  app.onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    info: { name: "mock-v2-agent", version: "1.0.0" },
    capabilities: {
      session: {
        fork: {},
        title: {},
      },
    },
  }));

  app.onRequest(acp.methods.agent.session.new, () => ({
    sessionId: "sess_1",
  }));

  app.onNotification(acp.methods.agent.session.cancel, ({ params }) => {
    cancelledSessions.push(params.sessionId);
    activeTurnAborts.get(params.sessionId)?.abort();
  });

  app.onRequest(acp.methods.agent.session.prompt, ({ params, client }) => {
    const firstBlock = params.prompt[0];
    const promptText =
      firstBlock !== undefined && acp.ContentBlock.isText(firstBlock) ? firstBlock.text : "";

    void (async () => {
      const sid = params.sessionId;
      const turnController = new AbortController();
      activeTurnAborts.set(sid, turnController);

      try {
        await client.notify(acp.methods.client.session.update, {
          sessionId: sid,
          update: { sessionUpdate: "state_update", state: "running" },
        });

        if (promptText === "full_flow") {
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "agent_thought_chunk",
              messageId: "m1",
              content: { type: "text", text: "Planning edit..." },
            },
          });

          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "plan_update",
              plan: {
                type: "items",
                planId: "p1",
                entries: [
                  { content: "Inspect file", priority: "high", status: "completed" },
                  { content: "Apply patch", priority: "high", status: "in_progress" },
                ],
              },
            },
          });

          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "tool_call_update",
              toolCallId: "tc1",
              title: "Edit app.ts",
              kind: "edit",
              status: "completed",
              content: [
                {
                  type: "diff",
                  changes: [{ operation: "modify", path: "/workspace/app.ts" }],
                  patch: { format: "git_patch", text: SAMPLE_GIT_PATCH },
                },
              ],
              locations: [{ path: "/workspace/app.ts", line: 1 }],
            },
          });

          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "terminal_update",
              terminalId: "term1",
              command: "bun test",
            },
          });
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "terminal_output_chunk",
              terminalId: "term1",
              data: Buffer.from("all tests passed\n", "utf8").toString("base64"),
            },
          });
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "terminal_update",
              terminalId: "term1",
              exitStatus: { exitCode: 0 },
            },
          });

          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "subagent_update",
              sessionId: "child_1",
              title: "Explorer",
              state: { state: "running" },
            },
          });
          await client.notify(acp.methods.client.session.update, {
            sessionId: "child_1",
            update: {
              sessionUpdate: "state_update",
              state: "idle",
              stopReason: "end_turn",
            },
          });

          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "agent_message_chunk",
              messageId: "m1",
              content: { type: "text", text: "Updated " },
            },
          });
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "agent_message_chunk",
              messageId: "m1",
              content: { type: "text", text: "app.ts." },
            },
          });
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "usage_update",
              used: 512,
              size: 200000,
              cost: { amount: 0.015, currency: "USD" },
            },
          });

          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" },
          });
        } else if (promptText === "ask_permission") {
          const permResp = await client.request(
            acp.methods.client.session.requestPermission,
            {
              sessionId: sid,
              title: "Run rm -rf?",
              description: "Needs explicit user approval",
              options: [
                { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
                { optionId: "reject_once", name: "Reject", kind: "reject_once" },
              ],
            },
            { cancellationSignal: turnController.signal },
          );
          lastPermissionOutcome = permResp.outcome;

          const elicitResp = await client.request(
            acp.methods.client.elicitation.create,
            {
              sessionId: sid,
              mode: "form",
              message: "Enter deploy env",
              requestedSchema: {
                type: "object",
                properties: {
                  env: { type: "string", title: "Environment" },
                },
                required: ["env"],
              },
            },
            { cancellationSignal: turnController.signal },
          );
          lastElicitationResponse = elicitResp;

          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "agent_message_chunk",
              messageId: "m_perm",
              content: { type: "text", text: "Permission and form handled." },
            },
          });
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" },
          });
        } else if (promptText === "cancellable_gate") {
          try {
            await client.request(
              acp.methods.client.session.requestPermission,
              {
                sessionId: sid,
                title: "Long running approval",
                options: [{ optionId: "ok", name: "OK", kind: "allow_once" }],
              },
              { cancellationSignal: turnController.signal },
            );
          } catch {
            // Cancelled via $/cancel_request when session/cancel arrived
          }
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: { sessionUpdate: "state_update", state: "idle", stopReason: "cancelled" },
          });
        } else {
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: {
              sessionUpdate: "agent_message_chunk",
              messageId: `m_${promptText}`,
              content: { type: "text", text: `Echo: ${promptText}` },
            },
          });
          await client.notify(acp.methods.client.session.update, {
            sessionId: sid,
            update: { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" },
          });
        }
      } finally {
        activeTurnAborts.delete(sid);
      }
    })();

    return { messageId: `user_${Date.now()}` };
  });

  return {
    app,
    getLastPermissionOutcome: () => lastPermissionOutcome,
    getLastElicitationResponse: () => lastElicitationResponse,
    getCancelledSessions: () => cancelledSessions,
  };
}

describe("@chat/adapter-acp (ACP v2 end-to-end)", () => {
  test("streams thoughts, plans, tool diffs, base64 terminal output, subagents, text, and usage", async () => {
    const mock = buildMockAcpV2Agent();
    const adapter = createAcpV2Adapter({
      cwd: "/workspace",
      transport: { kind: "in-process", agentApp: mock.app },
    });

    const store = new ChatStore({ adapters: [adapter] });
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "ACP v2",
      adapterId: "acp",
      modelId: "default",
      now: 1,
    });
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "full_flow",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 2,
    });

    await Bun.sleep(60);

    const thread = store.getState().threads["t1"]!;
    expect(thread.externalSessionId).toBe("sess_1");
    expect(thread.run.status).toBe("idle");
    expect(thread.usage).toEqual({ usedTokens: 512, contextSize: 200000, costUsd: 0.015 });

    const assistant = thread.nodes["a1"]!;
    expect(assistant.status).toBe("complete");
    expect(assistant.items["thought:m1"]).toMatchObject({
      kind: "reasoning",
      text: "Planning edit...",
    });
    expect(assistant.items["plan:p1"]).toMatchObject({
      kind: "plan",
      format: "items",
    });
    expect(assistant.items["tc:tc1"]).toMatchObject({
      kind: "tool_call",
      title: "Edit app.ts",
      status: "completed",
      content: [
        {
          type: "diff",
          diff: {
            path: "/workspace/app.ts",
            operation: "modify",
            patch: SAMPLE_GIT_PATCH,
          },
        },
      ],
    });
    expect(assistant.items["term:term1"]).toMatchObject({
      kind: "terminal",
      command: "bun test",
      output: "all tests passed\n",
      exitCode: 0,
    });
    expect(assistant.items["sub:child_1"]).toMatchObject({
      kind: "subagent",
      sessionId: "child_1",
      title: "Explorer",
    });
    expect(assistant.items["msg:m1"]).toEqual({
      kind: "text",
      id: "msg:m1",
      text: "Updated app.ts.",
    });

    adapter.dispose?.();
  });

  test("handles permission + elicitation gates and holds queued follow-up until resolved", async () => {
    const mock = buildMockAcpV2Agent();
    const adapter = createAcpV2Adapter({
      cwd: "/workspace",
      transport: { kind: "in-process", agentApp: mock.app },
    });

    const store = new ChatStore({ adapters: [adapter] });
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "Gates",
      adapterId: "acp",
      modelId: "default",
      now: 1,
    });
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "ask_permission",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 2,
    });

    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "follow_up",
      userNodeId: "u2",
      assistantNodeId: "a2",
      runId: "r2",
      queueItemId: "q2",
      now: 3,
    });

    await Bun.sleep(40);

    let thread = store.getState().threads["t1"]!;
    expect(thread.pendingGateOrder.length).toBe(1);
    expect(thread.queue.length).toBe(1);
    const permGateId = thread.pendingGateOrder[0]!;
    expect(thread.pendingGates[permGateId]?.kind).toBe("permission");

    store.dispatch({
      type: "GATE_RESOLVE",
      threadId: "t1",
      gateId: permGateId,
      resolution: { kind: "permission", outcome: "selected", optionId: "allow_once" },
      now: 4,
    });

    await Bun.sleep(40);

    thread = store.getState().threads["t1"]!;
    expect(thread.pendingGateOrder.length).toBe(1);
    const elicitGateId = thread.pendingGateOrder[0]!;
    expect(thread.pendingGates[elicitGateId]?.kind).toBe("elicitation");

    store.dispatch({
      type: "GATE_RESOLVE",
      threadId: "t1",
      gateId: elicitGateId,
      resolution: { kind: "elicitation", action: "accept", content: { env: "staging" } },
      now: 5,
    });

    await Bun.sleep(60);

    thread = store.getState().threads["t1"]!;
    expect(thread.run.status).toBe("idle");
    expect(thread.queue.length).toBe(0);
    expect(mock.getLastPermissionOutcome()).toEqual({
      outcome: "selected",
      optionId: "allow_once",
    });
    expect(mock.getLastElicitationResponse()).toEqual({
      action: "accept",
      content: { env: "staging" },
    });

    const path = getActivePath(thread);
    expect(path.length).toBe(4);
    expect(path[3]?.items["msg:m_follow_up"]).toEqual({
      kind: "text",
      id: "msg:m_follow_up",
      text: "Echo: follow_up",
    });

    adapter.dispose?.();
  });

  test("RUN_STOP sends session/cancel and clears pending permission gate cleanly", async () => {
    const mock = buildMockAcpV2Agent();
    const adapter = createAcpV2Adapter({
      cwd: "/workspace",
      transport: { kind: "in-process", agentApp: mock.app },
    });

    const store = new ChatStore({ adapters: [adapter] });
    store.dispatch({
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "Cancel",
      adapterId: "acp",
      modelId: "default",
      now: 1,
    });
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "cancellable_gate",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 2,
    });

    await Bun.sleep(40);
    expect(store.getState().threads["t1"]?.pendingGateOrder.length).toBe(1);

    store.dispatch({ type: "RUN_STOP", threadId: "t1", now: 3 });

    await Bun.sleep(40);
    const thread = store.getState().threads["t1"]!;
    expect(thread.run.status).toBe("idle");
    expect(thread.pendingGateOrder.length).toBe(0);
    expect(thread.nodes["a1"]?.status).toBe("cancelled");
    expect(mock.getCancelledSessions()).toEqual(["sess_1"]);

    adapter.dispose?.();
  });
});
