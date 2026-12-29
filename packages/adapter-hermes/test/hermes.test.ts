import { describe, expect, test } from "bun:test";
import type { AdapterEvent } from "@chat/core/contracts";
import type { MessageNode } from "@chat/core/types";
import { createHermesAdapter } from "../src/hermes-adapter.ts";

function sseResponse(chunks: readonly string[], dropError = false): Response {
  const encoder = new TextEncoder();
  let idx = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (idx < chunks.length) {
        controller.enqueue(encoder.encode(chunks[idx++]!));
      } else if (dropError) {
        controller.error(new Error("network drop"));
      } else {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

const sampleUserNode: MessageNode = {
  id: "u1",
  parentId: null,
  role: "user",
  status: "complete",
  createdAt: 1,
  externalId: null,
  errorMessage: null,
  itemOrder: ["u1:t", "u1:f"],
  items: {
    "u1:t": { kind: "text", id: "u1:t", text: "Check Kyoto flights" },
    "u1:f": {
      kind: "attachment",
      id: "u1:f",
      name: "plan.pdf",
      mimeType: "application/pdf",
      uri: "data:application/pdf;base64,AAA",
      sizeBytes: 1024,
    },
  },
};

describe("@chat/adapter-hermes (/v1/runs)", () => {
  test("creates run with Cloudflare Access headers, resumes mid-stream via Last-Event-ID, and handles approval + steer", async () => {
    const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] =
      [];
    let eventsAttempt = 0;
    let sandboxSeen = "";

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = (init?.headers as Record<string, string>) ?? {};
      const body = init?.body !== undefined ? String(init.body) : undefined;
      calls.push({ url, method, headers, body });

      if (url.endsWith("/v1/runs") && method === "POST") {
        return Response.json({ id: "run_42", session_id: "sess_9" });
      }
      if (url.endsWith("/v1/runs/run_42/events")) {
        eventsAttempt += 1;
        if (eventsAttempt === 1) {
          return sseResponse(
            [
              'id: 1\ndata: {"type":"reasoning.delta","item_id":"rs1","delta":"Checking..."}\n\n',
              'id: 2\ndata: {"type":"text.delta","item_id":"m1","delta":"Hello "}\n\n',
            ],
            true,
          );
        }
        return sseResponse([
          'id: 3\ndata: {"type":"browser.sandbox","active":true,"url":"https://browser.example.com","lease_label":"2h"}\n\n',
          'id: 4\ndata: {"type":"approval.required","gate_id":"g1","title":"Book flight"}\n\n',
          'id: 5\ndata: {"type":"text.delta","item_id":"m1","delta":"world!"}\n\n',
          'id: 6\ndata: {"type":"run.completed","usage":{"total_tokens":88,"cost":0.001}}\n\n',
        ]);
      }
      if (url.endsWith("/approval") || url.endsWith("/steer") || url.endsWith("/stop")) {
        return Response.json({ ok: true });
      }
      return new Response("not found", { status: 404 });
    }) as typeof globalThis.fetch;

    const adapter = createHermesAdapter({
      baseUrl: "https://agent.example.com/",
      getCredentials: () => ({
        jwt: "cf-jwt-abc",
        serviceClientId: "svc-id",
        serviceClientSecret: "svc-sec",
      }),
      getTools: () => [{ type: "web_search_preview" }],
      onBrowserSandbox: (sb) => {
        sandboxSeen = sb.url;
      },
      reconnectBaseDelayMs: 5,
      fetch: mockFetch,
    });

    const received: AdapterEvent[] = [];
    for await (const ev of adapter.run({
      threadId: "t_1",
      runId: "local_1",
      modelId: "anthropic/claude-sonnet-4",
      externalSessionId: null,
      messages: [sampleUserNode],
      signal: new AbortController().signal,
    })) {
      received.push(ev);
      if (ev.type === "gate_open") {
        await adapter.answerGate!("t_1", ev.gate.id, {
          kind: "permission",
          outcome: "selected",
          optionId: "allow_once",
        });
        await adapter.steer("t_1", "Prefer morning departure");
      }
    }

    const createCall = calls.find((c) => c.url.endsWith("/v1/runs"));
    expect(createCall?.headers["Cf-Access-Jwt-Assertion"]).toBe("cf-jwt-abc");
    expect(createCall?.headers["CF-Access-Client-Id"]).toBe("svc-id");
    expect(createCall?.headers["X-Hermes-Session-Id"]).toBe("t_1");

    const eventCalls = calls.filter((c) => c.url.endsWith("/v1/runs/run_42/events"));
    expect(eventCalls.length).toBe(2);
    expect(eventCalls[0]?.headers["Last-Event-ID"]).toBeUndefined();
    expect(eventCalls[1]?.headers["Last-Event-ID"]).toBe("2");

    expect(calls.some((c) => c.url.endsWith("/v1/runs/run_42/approval"))).toBe(true);
    expect(calls.some((c) => c.url.endsWith("/v1/runs/run_42/steer"))).toBe(true);
    expect(sandboxSeen).toBe("https://browser.example.com");

    const combinedText = received
      .filter((e) => e.type === "item_upsert" && e.upsert.kind === "text")
      .map((e) => (e.type === "item_upsert" && e.upsert.kind === "text" ? e.upsert.text : ""))
      .join("");
    expect(combinedText).toBe("Hello world!");
    expect(received[received.length - 1]).toEqual({ type: "complete", stopReason: "end_turn" });
  });

  test("sends POST /v1/runs/:id/stop when signal aborts", async () => {
    let stopCalled = false;
    const ac = new AbortController();

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/runs")) return Response.json({ id: "run_99" });
      if (url.endsWith("/v1/runs/run_99/stop")) {
        stopCalled = true;
        return Response.json({ ok: true });
      }
      if (url.endsWith("/v1/runs/run_99/events")) {
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  'id: 1\ndata: {"type":"text.delta","item_id":"m1","delta":"start"}\n\n',
                ),
              );
              init?.signal?.addEventListener("abort", () => controller.close());
            },
          }),
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        );
      }
      return new Response("ok");
    }) as typeof globalThis.fetch;

    const adapter = createHermesAdapter({
      baseUrl: "https://agent.example.com",
      getCredentials: () => null,
      fetch: mockFetch,
    });

    for await (const ev of adapter.run({
      threadId: "t_abort",
      runId: "local_2",
      modelId: "anthropic/claude-sonnet-4",
      externalSessionId: null,
      messages: [sampleUserNode],
      signal: ac.signal,
    })) {
      if (ev.type === "item_upsert") ac.abort();
    }

    await Bun.sleep(10);
    expect(stopCalled).toBe(true);
  });
});
