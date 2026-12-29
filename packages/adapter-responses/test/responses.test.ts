import { describe, expect, test } from "bun:test";
import type { AdapterEvent } from "@chat/core/contracts";
import type { MessageNode } from "@chat/core/types";
import { createOpenRouterAdapter } from "../src/responses-adapter.ts";
import { parseSseStream } from "../src/sse-stream.ts";

function streamFromChunks(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe("@chat/adapter-responses", () => {
  test("SSE parser handles split frames, CRLF, comments, and multi-line data", async () => {
    const stream = streamFromChunks([
      ": keep-alive\r\n",
      "event: response.output_text.del",
      'ta\r\ndata: {"type":"response.output_text.delta","delta":"hi"}\r\n\r\n',
      "data: line1\ndata: line2\n\n",
      "data: [DONE]\n\n",
    ]);

    const frames = [];
    for await (const f of parseSseStream(stream)) {
      frames.push(f);
    }

    expect(frames).toEqual([
      {
        event: "response.output_text.delta",
        data: '{"type":"response.output_text.delta","delta":"hi"}',
      },
      { event: null, data: "line1\nline2" },
      { event: null, data: "[DONE]" },
    ]);
  });

  test("SSE parser handles split UTF-8, double spaces, unterminated tail, and abort", async () => {
    const encoder = new TextEncoder();
    const emojiBytes = encoder.encode("data:  🚀日本語\n\nevent: tail\ndata: final-no-newline");
    // Split right in the middle of the 4-byte emoji UTF-8 sequence.
    const split = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(emojiBytes.subarray(0, 9));
        controller.enqueue(emojiBytes.subarray(9));
        controller.close();
      },
    });
    const frames = [];
    for await (const f of parseSseStream(split)) frames.push(f);
    expect(frames).toEqual([
      { event: null, data: " 🚀日本語" },
      { event: "tail", data: "final-no-newline" },
    ]);

    const abortController = new AbortController();
    let cancelled = false;
    const infinite = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(encoder.encode("data: chunk\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });
    const received = [];
    for await (const f of parseSseStream(infinite, abortController.signal)) {
      received.push(f.data);
      if (received.length === 2) abortController.abort();
    }
    expect(received).toEqual(["chunk", "chunk"]);
    expect(cancelled).toBe(true);
  });

  test("streams reasoning, text deltas, tool calls, citations, usage, and completion", async () => {
    const ssePayload = [
      'event: response.output_item.added\ndata: {"type":"response.output_item.added","item":{"id":"rs_1","type":"reasoning"}}\n\n',
      'event: response.reasoning_summary_text.delta\ndata: {"type":"response.reasoning_summary_text.delta","item_id":"rs_1","delta":"Checking "}\n\n',
      'event: response.reasoning_summary_text.done\ndata: {"type":"response.reasoning_summary_text.done","item_id":"rs_1","text":"Checking docs"}\n\n',
      'event: response.output_item.added\ndata: {"type":"response.output_item.added","item":{"id":"fc_1","type":"function_call","name":"get_weather","arguments":""}}\n\n',
      'event: response.function_call_arguments.delta\ndata: {"type":"response.function_call_arguments.delta","item_id":"fc_1","delta":"{\\"city\\":\\"SF\\"}"}\n\n',
      'event: response.function_call_arguments.done\ndata: {"type":"response.function_call_arguments.done","item_id":"fc_1","arguments":"{\\"city\\":\\"SF\\"}"}\n\n',
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","item_id":"msg_1","delta":"It is sunny"}\n\n',
      'event: response.output_text.annotation.added\ndata: {"type":"response.output_text.annotation.added","item_id":"msg_1","annotation_index":0,"annotation":{"type":"url_citation","url":"https://example.com","title":"Weather"}}\n\n',
      'event: response.completed\ndata: {"type":"response.completed","response":{"usage":{"total_tokens":142,"cost":0.0021}}}\n\n',
    ];

    let capturedAuth = "";
    let capturedModel = "";
    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const hdrs = init?.headers as Record<string, string>;
      capturedAuth = hdrs["Authorization"] ?? "";
      const parsedBody = JSON.parse(String(init?.body)) as { model: string };
      capturedModel = parsedBody.model;
      return new Response(streamFromChunks(ssePayload), {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }) as typeof globalThis.fetch;

    const adapter = createOpenRouterAdapter({
      getApiKey: () => "sk-or-test",
      fetch: mockFetch,
    });

    const userMsg: MessageNode = {
      id: "u1",
      parentId: null,
      role: "user",
      status: "complete",
      itemOrder: ["u1:text"],
      items: { "u1:text": { kind: "text", id: "u1:text", text: "Weather in SF?" } },
      externalId: null,
      errorMessage: null,
      createdAt: 1,
    };

    const events: AdapterEvent[] = [];
    for await (const ev of adapter.run({
      threadId: "t1",
      runId: "r1",
      modelId: "anthropic/claude-sonnet-4.5",
      externalSessionId: null,
      messages: [userMsg],
      signal: new AbortController().signal,
    })) {
      events.push(ev);
    }

    expect(capturedAuth).toBe("Bearer sk-or-test");
    expect(capturedModel).toBe("anthropic/claude-sonnet-4.5");
    expect(events.some((e) => e.type === "item_upsert" && e.upsert.kind === "reasoning")).toBe(
      true,
    );
    expect(
      events.some(
        (e) =>
          e.type === "item_upsert" &&
          e.upsert.kind === "tool_call" &&
          e.upsert.status === "completed",
      ),
    ).toBe(true);
    expect(
      events.some(
        (e) =>
          e.type === "item_upsert" &&
          e.upsert.kind === "citation" &&
          e.upsert.url === "https://example.com",
      ),
    ).toBe(true);
    expect(
      events.some((e) => e.type === "usage" && e.usedTokens === 142 && e.costUsd === 0.0021),
    ).toBe(true);
    expect(events[events.length - 1]).toEqual({ type: "complete", stopReason: "end_turn" });
  });

  test("maps HTTP errors cleanly without throwing", async () => {
    const mockFetch = (async () =>
      new Response("invalid api key", {
        status: 401,
        statusText: "Unauthorized",
      })) as unknown as typeof globalThis.fetch;

    const adapter = createOpenRouterAdapter({
      getApiKey: () => "bad-key",
      fetch: mockFetch,
    });

    const events: AdapterEvent[] = [];
    for await (const ev of adapter.run({
      threadId: "t1",
      runId: "r1",
      modelId: "openai/gpt-5",
      externalSessionId: null,
      messages: [],
      signal: new AbortController().signal,
    })) {
      events.push(ev);
    }

    expect(events).toEqual([{ type: "error", message: "HTTP 401: invalid api key" }]);
  });

  test("serializes multimodal attachments, dynamic headers, and web_search tools", async () => {
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};
    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = (init?.headers as Record<string, string>) ?? {};
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(streamFromChunks(["data: [DONE]\n\n"]), {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }) as typeof globalThis.fetch;

    const adapter = createOpenRouterAdapter({
      getApiKey: () => "sk-hermes",
      getHeaders: (req) => ({ "X-Hermes-Session-Id": req.threadId }),
      getTools: () => [{ type: "web_search_preview" }],
      getReasoningEffort: () => "medium",
      fetch: mockFetch,
    });

    const userMsg: MessageNode = {
      id: "u2",
      parentId: null,
      role: "user",
      status: "complete",
      itemOrder: ["u2:text", "u2:img", "u2:pdf"],
      items: {
        "u2:text": { kind: "text", id: "u2:text", text: "Summarize these" },
        "u2:img": {
          kind: "attachment",
          id: "u2:img",
          name: "whiteboard.png",
          mimeType: "image/png",
          uri: "data:image/png;base64,AAAA",
          sizeBytes: 1200,
        },
        "u2:pdf": {
          kind: "attachment",
          id: "u2:pdf",
          name: "budget.pdf",
          mimeType: "application/pdf",
          uri: "data:application/pdf;base64,BBBB",
          sizeBytes: 4200,
        },
      },
      externalId: null,
      errorMessage: null,
      createdAt: 1,
    };

    for await (const _ of adapter.run({
      threadId: "t_family",
      runId: "r2",
      modelId: "anthropic/claude-sonnet-4",
      externalSessionId: null,
      messages: [userMsg],
      signal: new AbortController().signal,
    })) {
      // consume stream
    }

    expect(capturedHeaders["X-Hermes-Session-Id"]).toBe("t_family");
    expect(capturedBody["tools"]).toEqual([{ type: "web_search_preview" }]);
    expect(capturedBody["reasoning"]).toEqual({ effort: "medium", summary: "auto" });
    expect(capturedBody["input"]).toEqual([
      {
        role: "user",
        content: [
          { type: "input_text", text: "Summarize these" },
          { type: "input_image", image_url: "data:image/png;base64,AAAA" },
          {
            type: "input_file",
            filename: "budget.pdf",
            file_data: "data:application/pdf;base64,BBBB",
          },
        ],
      },
    ]);
  });
});
