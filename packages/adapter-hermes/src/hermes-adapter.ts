import type { AdapterEvent, AdapterRunRequest, ChatAdapter } from "@chat/core/contracts";
import type { GateId, GateResolution, ThreadId } from "@chat/core/types";
import {
  decodeHermesRunEvent,
  parseRunCreated,
  serializeHermesInput,
  type HermesBrowserSandboxEvent,
} from "./hermes-protocol.ts";
import { parseHermesSseStream } from "./sse-stream.ts";

export type CloudflareAccessCredentials = {
  readonly jwt?: string | null;
  readonly serviceClientId?: string | null;
  readonly serviceClientSecret?: string | null;
  readonly bearerToken?: string | null;
};

export type HermesAdapterConfig = Partial<Pick<ChatAdapter, "id" | "name">> & {
  /** Base origin of your Cloudflare-protected auth-router (e.g. "https://agent.yourdomain.com"). */
  readonly baseUrl: string;
  readonly getCredentials: () =>
    Promise<CloudflareAccessCredentials | null> | CloudflareAccessCredentials | null;
  readonly getTools?: (request: AdapterRunRequest) => readonly Record<string, unknown>[];
  readonly getReasoningEffort?: (
    request: AdapterRunRequest,
  ) => "low" | "medium" | "high" | undefined;
  readonly onBrowserSandbox?: (event: HermesBrowserSandboxEvent) => void;
  readonly maxReconnectAttempts?: number;
  readonly reconnectBaseDelayMs?: number;
  readonly fetch?: typeof globalThis.fetch;
};

export type HermesChatAdapter = ChatAdapter & {
  readonly steer: (threadId: ThreadId, text: string) => Promise<boolean>;
};

function trimTrailingSlash(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

function buildAuthHeaders(
  creds: CloudflareAccessCredentials | null,
  threadId: ThreadId,
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Hermes-Session-Id": threadId,
  };
  if (creds === null) return headers;
  if (creds.jwt !== undefined && creds.jwt !== null && creds.jwt.length > 0) {
    headers["Cf-Access-Jwt-Assertion"] = creds.jwt;
  }
  if (
    creds.serviceClientId !== undefined &&
    creds.serviceClientId !== null &&
    creds.serviceClientId.length > 0 &&
    creds.serviceClientSecret !== undefined &&
    creds.serviceClientSecret !== null &&
    creds.serviceClientSecret.length > 0
  ) {
    headers["CF-Access-Client-Id"] = creds.serviceClientId;
    headers["CF-Access-Client-Secret"] = creds.serviceClientSecret;
  }
  if (
    creds.bearerToken !== undefined &&
    creds.bearerToken !== null &&
    creds.bearerToken.length > 0
  ) {
    headers["Authorization"] = `Bearer ${creds.bearerToken}`;
  }
  return headers;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function createHermesAdapter(config: HermesAdapterConfig): HermesChatAdapter {
  const fetchImpl = config.fetch ?? globalThis.fetch;
  const maxReconnects = config.maxReconnectAttempts ?? 4;
  const baseDelayMs = config.reconnectBaseDelayMs ?? 350;
  const activeRunByThread = new Map<ThreadId, string>();

  const postRunControl = async (
    threadId: ThreadId,
    remoteRunId: string,
    suffix: string,
    payload: Record<string, unknown>,
  ): Promise<boolean> => {
    const creds = await config.getCredentials();
    const res = await fetchImpl(
      `${trimTrailingSlash(config.baseUrl)}/v1/runs/${encodeURIComponent(remoteRunId)}/${suffix}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(creds, threadId),
        },
        body: JSON.stringify(payload),
      },
    );
    return res.ok;
  };

  return {
    id: config.id ?? "hermes",
    name: config.name ?? "Hermes",
    kind: "acp",

    async *run(request: AdapterRunRequest): AsyncIterable<AdapterEvent> {
      const origin = trimTrailingSlash(config.baseUrl);
      const creds = await config.getCredentials();
      const baseHeaders = buildAuthHeaders(creds, request.threadId);

      const body: Record<string, unknown> = {
        model: request.modelId,
        input: serializeHermesInput(request.messages, request.systemPrompt),
      };
      const tools = config.getTools?.(request);
      if (tools !== undefined && tools.length > 0) body["tools"] = tools;
      const effort = config.getReasoningEffort?.(request);
      if (effort !== undefined) body["reasoning"] = { effort, summary: "auto" };

      let createRes: Response;
      try {
        createRes = await fetchImpl(`${origin}/v1/runs`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...baseHeaders },
          body: JSON.stringify(body),
          signal: request.signal,
        });
      } catch (err) {
        if (request.signal.aborted) return;
        yield {
          type: "error",
          message: err instanceof Error ? err.message : "Unable to reach Hermes gateway",
        };
        return;
      }

      if (!createRes.ok) {
        const text = await createRes.text().catch(() => createRes.statusText);
        yield { type: "error", message: `HTTP ${createRes.status}: ${text.slice(0, 240)}` };
        return;
      }

      const created = parseRunCreated(await createRes.json().catch(() => null));
      if (created === null) {
        yield { type: "error", message: "Hermes /v1/runs returned invalid payload" };
        return;
      }

      const remoteRunId = created.runId;
      activeRunByThread.set(request.threadId, remoteRunId);
      if (created.sessionId !== null) {
        yield { type: "session_id", externalSessionId: created.sessionId };
      }

      const onAbort = () => {
        void postRunControl(request.threadId, remoteRunId, "stop", {}).catch(() => {});
      };
      request.signal.addEventListener("abort", onAbort, { once: true });

      let lastEventId: string | null = null;
      let attempt = 0;
      let completed = false;

      try {
        while (!completed && !request.signal.aborted) {
          const eventHeaders: Record<string, string> = {
            Accept: "text/event-stream",
            ...buildAuthHeaders(await config.getCredentials(), request.threadId),
          };
          if (lastEventId !== null) {
            eventHeaders["Last-Event-ID"] = lastEventId;
          }

          let streamRes: Response;
          try {
            streamRes = await fetchImpl(
              `${origin}/v1/runs/${encodeURIComponent(remoteRunId)}/events`,
              {
                method: "GET",
                headers: eventHeaders,
                signal: request.signal,
              },
            );
          } catch (err) {
            if (request.signal.aborted) return;
            attempt += 1;
            if (attempt > maxReconnects) {
              yield {
                type: "error",
                message: err instanceof Error ? err.message : "Hermes SSE connection lost",
              };
              return;
            }
            await sleep(baseDelayMs * attempt, request.signal);
            continue;
          }

          if (!streamRes.ok || streamRes.body === null) {
            const detail = await streamRes.text().catch(() => streamRes.statusText);
            if (streamRes.status >= 400 && streamRes.status < 500) {
              yield {
                type: "error",
                message: `HTTP ${streamRes.status}: ${detail.slice(0, 240)}`,
              };
              return;
            }
            attempt += 1;
            if (attempt > maxReconnects) {
              yield { type: "error", message: `HTTP ${streamRes.status}: ${detail.slice(0, 240)}` };
              return;
            }
            await sleep(baseDelayMs * attempt, request.signal);
            continue;
          }

          try {
            for await (const frame of parseHermesSseStream(streamRes.body, request.signal)) {
              if (request.signal.aborted) return;
              if (frame.id !== null && frame.id.length > 0) {
                lastEventId = frame.id;
              }
              const decoded = decodeHermesRunEvent(
                frame.data,
                frame.event,
                created.sessionId ?? remoteRunId,
              );
              if (decoded.sandbox !== undefined) {
                config.onBrowserSandbox?.(decoded.sandbox);
              }
              for (const ev of decoded.events) {
                yield ev;
              }
              if (decoded.terminal) {
                completed = true;
                break;
              }
            }
          } catch {
            // Stream dropped mid-flight (e.g. iOS background / cell tower switch); reconnect via Last-Event-ID.
          }

          if (!completed && !request.signal.aborted) {
            attempt += 1;
            if (attempt > maxReconnects) {
              yield { type: "error", message: "Hermes stream ended before completion" };
              return;
            }
            await sleep(baseDelayMs * attempt, request.signal);
          }
        }
      } finally {
        request.signal.removeEventListener("abort", onAbort);
        if (activeRunByThread.get(request.threadId) === remoteRunId) {
          activeRunByThread.delete(request.threadId);
        }
      }
    },

    async answerGate(threadId: ThreadId, gateId: GateId, resolution: GateResolution) {
      const remoteRunId = activeRunByThread.get(threadId);
      if (remoteRunId === undefined) return;
      await postRunControl(threadId, remoteRunId, "approval", {
        gate_id: gateId,
        resolution,
      }).catch(() => {});
    },

    async steer(threadId: ThreadId, text: string): Promise<boolean> {
      const remoteRunId = activeRunByThread.get(threadId);
      if (remoteRunId === undefined) return false;
      return postRunControl(threadId, remoteRunId, "steer", { text }).catch(() => false);
    },
  };
}
