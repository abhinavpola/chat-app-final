import type { AdapterEvent, AdapterRunRequest, ChatAdapter } from "@chat/core/contracts";
import { decodeResponsesSseData, serializeMessagesToResponsesInput } from "./responses-protocol.ts";
import { parseSseStream } from "./sse-stream.ts";

export type ResponsesAdapterConfig = Partial<Pick<ChatAdapter, "id" | "name">> & {
  readonly baseUrl: string;
  readonly getApiKey: () => Promise<string | null> | string | null;
  readonly headers?: Readonly<Record<string, string>>;
  readonly getHeaders?: (
    request: AdapterRunRequest,
  ) => Promise<Readonly<Record<string, string>>> | Readonly<Record<string, string>>;
  readonly getTools?: (request: AdapterRunRequest) => readonly Record<string, unknown>[];
  readonly getReasoningEffort?: (
    request: AdapterRunRequest,
  ) => "low" | "medium" | "high" | undefined;
  readonly fetch?: typeof globalThis.fetch;
  readonly reasoningEffort?: "low" | "medium" | "high";
};

export const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
export const OPENROUTER_RESPONSES_URL = "https://openrouter.ai/api/v1/responses";

export function createResponsesAdapter(config: ResponsesAdapterConfig): ChatAdapter {
  const id = config.id ?? "responses";
  const name = config.name ?? "Responses API";
  const fetchFn = config.fetch ?? globalThis.fetch;

  return {
    id,
    name,
    kind: "llm",

    async *run(request: AdapterRunRequest): AsyncIterable<AdapterEvent> {
      const apiKey = await config.getApiKey();
      const dynamicHeaders =
        config.getHeaders !== undefined ? await config.getHeaders(request) : {};
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        ...config.headers,
        ...dynamicHeaders,
      };
      if (apiKey !== null && apiKey.length > 0) {
        headers["Authorization"] = `Bearer ${apiKey}`;
      }

      const body: Record<string, unknown> = {
        model: request.modelId,
        input: serializeMessagesToResponsesInput(request.messages, request.systemPrompt),
        stream: true,
      };
      const effort = config.getReasoningEffort?.(request) ?? config.reasoningEffort;
      if (effort !== undefined) {
        body["reasoning"] = { effort, summary: "auto" };
      }
      const tools = config.getTools?.(request);
      if (tools !== undefined && tools.length > 0) {
        body["tools"] = tools;
      }

      const response = await fetchFn(config.baseUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: request.signal,
      });

      if (!response.ok) {
        const errorBody = await response.text().catch(() => "");
        yield {
          type: "error",
          message: `HTTP ${response.status}: ${errorBody.slice(0, 400) || response.statusText}`,
        };
        return;
      }

      if (response.body === null) {
        yield { type: "error", message: "Response body stream is null" };
        return;
      }

      let finished = false;
      for await (const frame of parseSseStream(response.body, request.signal)) {
        if (frame.data === "[DONE]") {
          if (!finished) {
            yield { type: "complete", stopReason: "end_turn" };
          }
          return;
        }
        const decoded = decodeResponsesSseData(frame.data);
        for (const ev of decoded) {
          if (ev.type === "complete" || ev.type === "error") {
            finished = true;
          }
          yield ev;
        }
      }

      if (!finished) {
        yield {
          type: "complete",
          stopReason: request.signal.aborted ? "cancelled" : "end_turn",
        };
      }
    },
  };
}

export function createOpenRouterAdapter(
  options: Omit<ResponsesAdapterConfig, "baseUrl"> & { readonly baseUrl?: string },
): ChatAdapter {
  return createResponsesAdapter({
    id: options.id ?? "openrouter",
    name: options.name ?? "OpenRouter",
    baseUrl: options.baseUrl ?? OPENROUTER_RESPONSES_URL,
    ...options,
  });
}

export function createOpenAIResponsesAdapter(
  options: Omit<ResponsesAdapterConfig, "baseUrl"> & { readonly baseUrl?: string },
): ChatAdapter {
  return createResponsesAdapter({
    id: options.id ?? "openai",
    name: options.name ?? "OpenAI Responses",
    baseUrl: options.baseUrl ?? OPENAI_RESPONSES_URL,
    ...options,
  });
}
