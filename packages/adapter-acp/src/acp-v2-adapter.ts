import * as acp from "@agentclientprotocol/sdk/experimental/v2/unstable";
import type { AdapterEvent, AdapterRunRequest, ChatAdapter } from "@chat/core/contracts";
import type { GateId, GateResolution, PendingGate, ThreadId } from "@chat/core/types";
import { createAsyncQueue, definedValues, type AsyncQueue } from "@chat/core/primitives";
import {
  decodeAcpMetaUpdate,
  extractStateBackground,
  isBackgroundPermission,
  mapPermissionOptionKind,
  type AcpSessionMetaEvent,
} from "./acp-session-meta.ts";
import { decodeAcpSessionUpdate } from "./acp-session-updates.ts";
import {
  openAcpTransport,
  type AcpTransportConfig,
  type OpenedAcpTransport,
} from "./acp-transport.ts";

export type { AcpSessionMetaEvent } from "./acp-session-meta.ts";
export type { AcpTransportConfig } from "./acp-transport.ts";

export type AcpV2AdapterConfig = Partial<Pick<ChatAdapter, "id" | "name">> & {
  readonly cwd: string;
  readonly transport: AcpTransportConfig;
  readonly clientInfo?: { readonly name: string; readonly version: string };
  readonly mcpServers?: readonly acp.McpServer[];
  readonly onSessionMeta?: (event: AcpSessionMetaEvent) => void;
};

type PendingGateResolver = {
  readonly kind: PendingGate["kind"];
  resolve(resolution: GateResolution): void;
};

type SessionRuntime = {
  readonly sessionId: string;
  activeQueue: AsyncQueue<AdapterEvent> | null;
  background: readonly acp.BackgroundWork[] | null;
  cancellableToolCalls: Set<string>;
  cancellableTerminals: Set<string>;
  childSessions: Set<string>;
};

function toggleCancellable(
  set: Set<string>,
  itemId: string,
  capabilities: { readonly cancel?: unknown } | null | undefined,
): void {
  if (capabilities === undefined) return;
  if (capabilities?.cancel) set.add(itemId);
  else set.delete(itemId);
}

export interface AcpV2Adapter extends ChatAdapter {
  connect(): Promise<acp.InitializeResponse>;
  getCapabilities(): acp.AgentCapabilities | null;
  listSessions(params?: acp.ListSessionsRequest): Promise<acp.ListSessionsResponse>;
  resumeSession(
    sessionId: string,
    options?: Partial<Pick<acp.ResumeSessionRequest, "replayFrom" | "cwd">>,
  ): Promise<acp.ResumeSessionResponse>;
  forkSession(params: acp.ForkSessionRequest): Promise<acp.ForkSessionResponse>;
  rewindSession(params: acp.RewindSessionRequest): Promise<acp.RewindSessionResponse>;
  setSessionTitle(sessionId: string, title: string): Promise<acp.SetSessionTitleResponse>;
  setConfigOption(
    params: acp.SetSessionConfigOptionRequest,
  ): Promise<acp.SetSessionConfigOptionResponse>;
  closeSession(sessionId: string): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
  cancelToolCall(sessionId: string, toolCallId: string): Promise<void>;
  cancelTerminal(sessionId: string, terminalId: string): Promise<void>;
  cancelSubagent(childSessionId: string): Promise<void>;
}

export function createAcpV2Adapter(config: AcpV2AdapterConfig): AcpV2Adapter {
  let openedTransport: OpenedAcpTransport | null = null;
  let connection: acp.ClientConnection | null = null;
  let initResponse: acp.InitializeResponse | null = null;
  let connectPromise: Promise<acp.InitializeResponse> | null = null;

  const sessions = new Map<string, SessionRuntime>();
  const threadToSession = new Map<ThreadId, string>();
  const childToParent = new Map<string, string>();
  const pendingGates = new Map<GateId, PendingGateResolver>();
  let gateSeq = 0;

  function getOrCreateRuntime(sessionId: string): SessionRuntime {
    let rt = sessions.get(sessionId);
    if (rt === undefined) {
      rt = {
        sessionId,
        activeQueue: null,
        background: null,
        cancellableToolCalls: new Set(),
        cancellableTerminals: new Set(),
        childSessions: new Set(),
      };
      sessions.set(sessionId, rt);
    }
    return rt;
  }

  function findQueue(sessionId: string): AsyncQueue<AdapterEvent> | null {
    const direct = sessions.get(sessionId)?.activeQueue;
    if (direct !== null && direct !== undefined) return direct;
    const parentId = childToParent.get(sessionId);
    return parentId !== undefined ? (sessions.get(parentId)?.activeQueue ?? null) : null;
  }

  function awaitGate<R>(
    queue: AsyncQueue<AdapterEvent>,
    signal: AbortSignal,
    gate: PendingGate,
    onAbortResponse: R,
    mapResolution: (resolution: GateResolution) => R,
  ): Promise<R> {
    queue.push({ type: "gate_open", gate });
    return new Promise<R>((resolve) => {
      const onAbort = () => {
        pendingGates.delete(gate.id);
        queue.push({ type: "gate_cancelled", gateId: gate.id });
        resolve(onAbortResponse);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      pendingGates.set(gate.id, {
        kind: gate.kind,
        resolve: (resolution) => {
          signal.removeEventListener("abort", onAbort);
          pendingGates.delete(gate.id);
          resolve(mapResolution(resolution));
        },
      });
    });
  }

  function handleSessionUpdate({ sessionId, update }: acp.UpdateSessionNotification): void {
    const rt = getOrCreateRuntime(sessionId);
    const queue = findQueue(sessionId);

    if (acp.SessionUpdate.isToolCallUpdate(update)) {
      toggleCancellable(rt.cancellableToolCalls, update.toolCallId, update.capabilities);
    } else if (acp.SessionUpdate.isTerminalUpdate(update)) {
      toggleCancellable(rt.cancellableTerminals, update.terminalId, update.capabilities);
    } else if (acp.SessionUpdate.isSubagentUpdate(update)) {
      rt.childSessions.add(update.sessionId);
      childToParent.set(update.sessionId, sessionId);
    } else if (acp.SessionUpdate.isStateUpdate(update)) {
      const bg = extractStateBackground(update);
      if (bg !== undefined) {
        rt.background = bg ?? null;
        config.onSessionMeta?.({ type: "background_work", sessionId, background: rt.background });
      }
    } else {
      const meta = decodeAcpMetaUpdate(sessionId, update);
      if (meta !== null) config.onSessionMeta?.(meta);
    }

    if (queue === null) return;
    const decoded = decodeAcpSessionUpdate(update);
    const isChild = childToParent.has(sessionId);
    for (const ev of decoded.events) {
      if (isChild && (ev.type === "complete" || ev.type === "error")) continue;
      queue.push(ev);
    }
    if (!isChild && decoded.idleReached) {
      queue.close();
      rt.activeQueue = null;
    }
  }

  async function ensureConnected(): Promise<{
    readonly conn: acp.ClientConnection;
    readonly init: acp.InitializeResponse;
  }> {
    if (connection !== null && initResponse !== null && !connection.signal.aborted) {
      return { conn: connection, init: initResponse };
    }
    if (connectPromise === null) {
      connectPromise = (async () => {
        const opened = await openAcpTransport(config.transport);
        openedTransport = opened;
        const clientApp = acp.client({ name: config.clientInfo?.name ?? "chat-app-final" });
        clientApp.onNotification(acp.methods.client.session.update, ({ params }) =>
          handleSessionUpdate(params),
        );
        clientApp.onNotification(acp.methods.client.auth.statusUpdate, ({ params }) =>
          config.onSessionMeta?.({ type: "auth_status", params }),
        );
        clientApp.onNotification(acp.methods.client.quota.statusUpdate, ({ params }) =>
          config.onSessionMeta?.({ type: "quota_status", params }),
        );

        clientApp.onRequest(
          acp.methods.client.session.requestPermission,
          async ({ params, signal }): Promise<acp.RequestPermissionResponse> => {
            const queue = findQueue(params.sessionId);
            if (signal.aborted || queue === null) return { outcome: { outcome: "cancelled" } };
            return awaitGate(
              queue,
              signal,
              {
                kind: "permission",
                id: `perm_${++gateSeq}`,
                sessionId: params.sessionId,
                title: params.title,
                description: params.description ?? "",
                options: params.options.map((o) => ({
                  id: o.optionId,
                  label: o.name,
                  kind: mapPermissionOptionKind(o.kind),
                })),
                background: isBackgroundPermission(
                  getOrCreateRuntime(params.sessionId).background,
                  params,
                ),
              },
              { outcome: { outcome: "cancelled" } },
              (res) =>
                res.kind === "permission" && res.outcome === "selected"
                  ? { outcome: { outcome: "selected", optionId: res.optionId } }
                  : { outcome: { outcome: "cancelled" } },
            );
          },
        );

        clientApp.onRequest(
          acp.methods.client.elicitation.create,
          async ({ params, signal }): Promise<acp.CreateElicitationResponse> => {
            const sessionId =
              "sessionId" in params && typeof params.sessionId === "string" ? params.sessionId : "";
            const queue = sessionId.length > 0 ? findQueue(sessionId) : null;
            if (signal.aborted || queue === null) return { action: "cancel" };
            const isForm = acp.CreateElicitationRequest.isForm(params);
            const isUrl = acp.CreateElicitationRequest.isUrl(params);
            return awaitGate(
              queue,
              signal,
              {
                kind: "elicitation",
                id: `elicit_${++gateSeq}`,
                sessionId,
                mode: isUrl ? "url" : "form",
                message: params.message,
                url: isUrl ? params.url : null,
                schema: isForm
                  ? (params.requestedSchema as unknown as Readonly<Record<string, unknown>>)
                  : null,
              },
              { action: "cancel" },
              (res) => {
                if (res.kind === "elicitation" && res.action === "accept") {
                  return {
                    action: "accept",
                    content: (res.content ?? {}) as Record<
                      string,
                      string | number | boolean | string[]
                    >,
                  };
                }
                if (res.kind === "elicitation" && res.action === "decline") {
                  return { action: "decline" };
                }
                return { action: "cancel" };
              },
            );
          },
        );

        const conn =
          "writable" in opened.target
            ? clientApp.connect(opened.target)
            : clientApp.connect(opened.target);
        connection = conn;
        initResponse = await conn.agent.request(acp.methods.agent.initialize, {
          protocolVersion: acp.PROTOCOL_VERSION,
          info: {
            name: config.clientInfo?.name ?? "chat-app-final",
            version: config.clientInfo?.version ?? "0.1.0",
          },
          capabilities: { elicitation: { form: {}, url: {} } },
        });
        return initResponse;
      })();
    }
    const init = await connectPromise;
    return { conn: connection!, init };
  }

  return {
    id: config.id ?? "acp",
    name: config.name ?? "ACP v2 Agent",
    kind: "acp",

    async connect() {
      return (await ensureConnected()).init;
    },

    getCapabilities() {
      return initResponse?.capabilities ?? null;
    },

    async *run(request: AdapterRunRequest): AsyncIterable<AdapterEvent> {
      const { conn } = await ensureConnected();
      let sessionId = request.externalSessionId ?? threadToSession.get(request.threadId) ?? null;

      if (sessionId === null) {
        const created = await conn.agent.request(
          acp.methods.agent.session.new,
          definedValues({
            cwd: config.cwd,
            mcpServers:
              config.mcpServers !== undefined && config.mcpServers.length > 0
                ? [...config.mcpServers]
                : undefined,
          }),
        );
        sessionId = created.sessionId;
        threadToSession.set(request.threadId, sessionId);
        if (created.configOptions !== undefined) {
          config.onSessionMeta?.({
            type: "config_options",
            sessionId,
            options: created.configOptions,
          });
        }
        if (created.availableCommands !== undefined) {
          config.onSessionMeta?.({
            type: "available_commands",
            sessionId,
            commands: created.availableCommands,
          });
        }
        yield { type: "session_id", externalSessionId: sessionId };
      } else if (!sessions.has(sessionId)) {
        threadToSession.set(request.threadId, sessionId);
      }

      const rt = getOrCreateRuntime(sessionId);
      const queue = createAsyncQueue<AdapterEvent>();
      rt.activeQueue = queue;

      const lastMsg = request.messages[request.messages.length - 1];
      const promptBlocks: acp.ContentBlock[] = [];
      if (lastMsg !== undefined) {
        for (const itemId of lastMsg.itemOrder) {
          const item = lastMsg.items[itemId];
          if (item?.kind === "text" && item.text.length > 0) {
            promptBlocks.push({ type: "text", text: item.text });
          } else if (item?.kind === "attachment") {
            promptBlocks.push({
              type: "resource_link",
              uri: item.uri,
              name: item.name,
              mimeType: item.mimeType,
            });
          }
        }
      }
      if (promptBlocks.length === 0) promptBlocks.push({ type: "text", text: "" });

      const onAbort = () => {
        void conn.agent.notify(acp.methods.agent.session.cancel, { sessionId }).catch(() => {});
      };
      request.signal.addEventListener("abort", onAbort, { once: true });

      const promptPromise = conn.agent
        .request(acp.methods.agent.session.prompt, {
          sessionId,
          prompt: promptBlocks,
          idempotencyKey: request.runId,
        })
        .catch((err) => {
          queue.push({ type: "error", message: err instanceof Error ? err.message : String(err) });
          queue.close();
          if (rt.activeQueue === queue) rt.activeQueue = null;
        });

      try {
        for await (const ev of queue) yield ev;
        await promptPromise;
      } finally {
        request.signal.removeEventListener("abort", onAbort);
        if (rt.activeQueue === queue) rt.activeQueue = null;
      }
    },

    async answerGate(_threadId: ThreadId, gateId: GateId, resolution: GateResolution) {
      pendingGates.get(gateId)?.resolve(resolution);
    },

    async listSessions(params = {}) {
      return (await ensureConnected()).conn.agent.request(acp.methods.agent.session.list, params);
    },

    async resumeSession(sessionId, options) {
      const { conn } = await ensureConnected();
      const rt = getOrCreateRuntime(sessionId);
      for (const childId of rt.childSessions) {
        childToParent.delete(childId);
        sessions.delete(childId);
      }
      rt.childSessions.clear();
      return conn.agent.request(
        acp.methods.agent.session.resume,
        definedValues({
          sessionId,
          cwd: options?.cwd ?? config.cwd,
          replayFrom: options?.replayFrom,
        }),
      );
    },

    async forkSession(params) {
      return (await ensureConnected()).conn.agent.request(acp.methods.agent.session.fork, params);
    },

    async rewindSession(params) {
      return (await ensureConnected()).conn.agent.request(acp.methods.agent.session.rewind, params);
    },

    async setSessionTitle(sessionId, title) {
      return (await ensureConnected()).conn.agent.request(acp.methods.agent.session.setTitle, {
        sessionId,
        title,
      });
    },

    async setConfigOption(params) {
      return (await ensureConnected()).conn.agent.request(
        acp.methods.agent.session.setConfigOption,
        params,
      );
    },

    async closeSession(sessionId) {
      await (
        await ensureConnected()
      ).conn.agent.request(acp.methods.agent.session.close, {
        sessionId,
      });
      sessions.delete(sessionId);
    },

    async deleteSession(sessionId) {
      await (
        await ensureConnected()
      ).conn.agent.request(acp.methods.agent.session.delete, {
        sessionId,
      });
      sessions.delete(sessionId);
    },

    async cancelToolCall(sessionId, toolCallId) {
      await (
        await ensureConnected()
      ).conn.agent.request(acp.methods.agent.toolCall.cancel, {
        sessionId,
        toolCallId,
      });
    },

    async cancelTerminal(sessionId, terminalId) {
      await (
        await ensureConnected()
      ).conn.agent.request(acp.methods.agent.terminal.cancel, {
        sessionId,
        terminalId,
      });
    },

    async cancelSubagent(childSessionId) {
      await (
        await ensureConnected()
      ).conn.agent.notify(acp.methods.agent.session.cancel, {
        sessionId: childSessionId,
      });
    },

    dispose() {
      for (const [, pending] of pendingGates) {
        pending.resolve(
          pending.kind === "permission"
            ? { kind: "permission", outcome: "cancelled" }
            : { kind: "elicitation", action: "cancel" },
        );
      }
      pendingGates.clear();
      connection?.close();
      connection = null;
      initResponse = null;
      connectPromise = null;
      openedTransport?.close();
      openedTransport = null;
      sessions.clear();
      threadToSession.clear();
      childToParent.clear();
    },
  };
}
