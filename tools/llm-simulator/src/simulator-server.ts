import {
  chunkText,
  createSeededRng,
  generateLoremMarkdown,
  parseKeyValueOverrides,
  parsePromptDirectives,
  resolveSimulatorConfig,
  SIMULATOR_PRESETS,
  type SimulatorConfig,
  type SimulatorOverrides,
} from "./simulator-scenarios.ts";

const CORS_HEADERS: Readonly<Record<string, string>> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers":
    "content-type, authorization, x-sim-preset, x-sim-tps, x-sim-stutter, x-sim-ttft, x-sim-seed, x-sim-paragraphs, x-sim-splitsse",
};

const encoder = new TextEncoder();

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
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

function formatSseFrame(payload: Record<string, unknown>): string {
  return `event: ${String(payload["type"] ?? "message")}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function extractLastUserText(body: unknown): string {
  if (typeof body !== "object" || body === null) return "";
  const input = (body as { input?: unknown }).input;
  if (typeof input === "string") return input;
  if (!Array.isArray(input)) return "";
  for (let i = input.length - 1; i >= 0; i--) {
    const entry = input[i];
    if (
      typeof entry === "object" &&
      entry !== null &&
      (entry as { role?: unknown }).role === "user" &&
      typeof (entry as { content?: unknown }).content === "string"
    ) {
      return (entry as { content: string }).content;
    }
  }
  return "";
}

function extractHeaderOverrides(headers: Headers): SimulatorOverrides {
  const pairs: Record<string, string> = {};
  headers.forEach((value, key) => {
    if (key.toLowerCase().startsWith("x-sim-")) {
      pairs[key.slice(6)] = value;
    }
  });
  return parseKeyValueOverrides(pairs);
}

function extractQueryOverrides(url: URL): SimulatorOverrides {
  const pairs: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    pairs[key] = value;
  });
  return parseKeyValueOverrides(pairs);
}

async function emitSsePayload(
  controller: ReadableStreamDefaultController<Uint8Array>,
  frame: string,
  splitBytes: boolean,
  rng: () => number,
  signal: AbortSignal,
): Promise<void> {
  const bytes = encoder.encode(frame);
  if (!splitBytes || bytes.length < 16) {
    controller.enqueue(bytes);
    return;
  }
  const splitAt = 4 + Math.floor(rng() * (bytes.length - 8));
  controller.enqueue(bytes.subarray(0, splitAt));
  await abortableSleep(1, signal);
  if (!signal.aborted) {
    controller.enqueue(bytes.subarray(splitAt));
  }
}

export type StartedSimulatorServer = {
  readonly url: string;
  readonly responsesUrl: string;
  readonly port: number;
  getDefaults(): SimulatorConfig;
  setDefaults(overrides: SimulatorOverrides): SimulatorConfig;
  resetDefaults(): SimulatorConfig;
  stop(): void;
};

export function startSimulatorServer(
  options: {
    readonly port?: number;
    readonly hostname?: string;
    readonly defaults?: SimulatorOverrides;
  } = {},
): StartedSimulatorServer {
  let defaultOverrides: SimulatorOverrides = options.defaults ?? {};
  let reqSeq = 0;

  const server = Bun.serve({
    port: options.port ?? 4100,
    hostname: options.hostname ?? "127.0.0.1",
    idleTimeout: 120,

    async fetch(req: Request): Promise<Response> {
      const url = new URL(req.url);

      if (req.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      if (url.pathname === "/health") {
        return Response.json(
          { ok: true, defaults: resolveSimulatorConfig(defaultOverrides) },
          { headers: CORS_HEADERS },
        );
      }

      if (url.pathname === "/_sim/presets") {
        return Response.json(
          { presets: SIMULATOR_PRESETS, active: resolveSimulatorConfig(defaultOverrides) },
          { headers: CORS_HEADERS },
        );
      }

      if (url.pathname === "/_sim/config") {
        if (req.method === "GET") {
          return Response.json(resolveSimulatorConfig(defaultOverrides), { headers: CORS_HEADERS });
        }
        if (req.method === "DELETE") {
          defaultOverrides = {};
          return Response.json(resolveSimulatorConfig(defaultOverrides), { headers: CORS_HEADERS });
        }
        if (req.method === "POST") {
          const patch = (await req.json()) as SimulatorOverrides;
          defaultOverrides = { ...defaultOverrides, ...patch };
          return Response.json(resolveSimulatorConfig(defaultOverrides), { headers: CORS_HEADERS });
        }
      }

      if (url.pathname !== "/v1/responses" || req.method !== "POST") {
        return Response.json(
          { error: { message: `Not found: ${req.method} ${url.pathname}` } },
          { status: 404, headers: CORS_HEADERS },
        );
      }

      let body: Record<string, unknown> = {};
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        // empty body ok
      }

      const prompt = extractLastUserText(body);
      const bodySim =
        typeof body["sim"] === "object" && body["sim"] !== null
          ? (body["sim"] as SimulatorOverrides)
          : undefined;
      const config = resolveSimulatorConfig(
        defaultOverrides,
        extractQueryOverrides(url),
        extractHeaderOverrides(req.headers),
        bodySim,
        parsePromptDirectives(prompt),
      );

      if (config.httpStatus !== 200) {
        return Response.json(
          {
            error: {
              message: `Simulated HTTP ${config.httpStatus} error (${config.preset})`,
              type: "simulated_error",
            },
          },
          { status: config.httpStatus, headers: CORS_HEADERS },
        );
      }

      const runSeq = ++reqSeq;
      const rng = createSeededRng(config.seed + runSeq);
      const signal = req.signal;

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            await abortableSleep(config.ttftMs, signal);
            if (signal.aborted) {
              controller.close();
              return;
            }

            if (config.includeReasoning) {
              const rsId = `rs_${runSeq}`;
              await emitSsePayload(
                controller,
                formatSseFrame({
                  type: "response.output_item.added",
                  output_index: 0,
                  item: { id: rsId, type: "reasoning", status: "in_progress" },
                }),
                config.splitSseBytes,
                rng,
                signal,
              );
              const thought =
                "Planning simulated response structure, checking streaming timing parameters, and generating deterministic lorem ipsum output.";
              for (const part of chunkText(thought, 10, 22, rng)) {
                if (signal.aborted) return;
                await emitSsePayload(
                  controller,
                  formatSseFrame({
                    type: "response.reasoning_text.delta",
                    item_id: rsId,
                    delta: part,
                  }),
                  config.splitSseBytes,
                  rng,
                  signal,
                );
                await abortableSleep(18, signal);
              }
              await emitSsePayload(
                controller,
                formatSseFrame({
                  type: "response.reasoning_text.done",
                  item_id: rsId,
                  text: thought,
                }),
                config.splitSseBytes,
                rng,
                signal,
              );
            }

            if (config.includeToolCall) {
              const fcId = `fc_${runSeq}`;
              await emitSsePayload(
                controller,
                formatSseFrame({
                  type: "response.output_item.added",
                  output_index: 1,
                  item: { id: fcId, type: "function_call", name: "lookup_docs", arguments: "" },
                }),
                config.splitSseBytes,
                rng,
                signal,
              );
              const args = JSON.stringify({
                query: prompt.slice(0, 48) || "lorem ipsum",
                limit: 3,
              });
              for (const part of chunkText(args, 6, 14, rng)) {
                if (signal.aborted) return;
                await emitSsePayload(
                  controller,
                  formatSseFrame({
                    type: "response.function_call_arguments.delta",
                    item_id: fcId,
                    delta: part,
                  }),
                  config.splitSseBytes,
                  rng,
                  signal,
                );
                await abortableSleep(15, signal);
              }
              await emitSsePayload(
                controller,
                formatSseFrame({
                  type: "response.function_call_arguments.done",
                  item_id: fcId,
                  arguments: args,
                }),
                config.splitSseBytes,
                rng,
                signal,
              );
            }

            const msgId = `msg_${runSeq}`;
            const markdown = generateLoremMarkdown(config, prompt, rng);
            const chunks = chunkText(markdown, config.chunkMinChars, config.chunkMaxChars, rng);
            const baseIntervalMs = Math.max(1, Math.round(1000 / Math.max(1, config.tokensPerSec)));
            let burstRemaining = 0;

            for (let i = 0; i < chunks.length; i++) {
              if (signal.aborted) return;

              if (config.dropAfterChunks !== null && i >= config.dropAfterChunks) {
                controller.close();
                return;
              }
              if (config.failAfterChunks !== null && i >= config.failAfterChunks) {
                await emitSsePayload(
                  controller,
                  formatSseFrame({
                    type: "response.failed",
                    response: {
                      error: { message: `Simulated mid-stream failure after ${i} chunks` },
                    },
                  }),
                  false,
                  rng,
                  signal,
                );
                controller.close();
                return;
              }

              await emitSsePayload(
                controller,
                formatSseFrame({
                  type: "response.output_text.delta",
                  item_id: msgId,
                  delta: chunks[i]!,
                }),
                config.splitSseBytes,
                rng,
                signal,
              );

              if (burstRemaining > 0) {
                burstRemaining--;
                continue;
              }
              if (config.burstChance > 0 && rng() < config.burstChance) {
                burstRemaining = Math.max(1, config.burstChunks - 1);
                continue;
              }
              let sleepMs = baseIntervalMs;
              if (config.stutterChance > 0 && rng() < config.stutterChance) {
                sleepMs =
                  config.stutterMinMs +
                  Math.floor(rng() * Math.max(1, config.stutterMaxMs - config.stutterMinMs));
              }
              await abortableSleep(sleepMs, signal);
            }

            if (signal.aborted) return;

            if (config.includeCitations) {
              await emitSsePayload(
                controller,
                formatSseFrame({
                  type: "response.output_text.annotation.added",
                  item_id: msgId,
                  annotation_index: 0,
                  annotation: {
                    type: "url_citation",
                    title: "Simulated Spec Reference",
                    url: "https://example.com/spec",
                  },
                }),
                false,
                rng,
                signal,
              );
            }

            if (config.incompleteReason !== null) {
              await emitSsePayload(
                controller,
                formatSseFrame({
                  type: "response.incomplete",
                  response: { incomplete_details: { reason: config.incompleteReason } },
                }),
                false,
                rng,
                signal,
              );
            } else {
              await emitSsePayload(
                controller,
                formatSseFrame({
                  type: "response.completed",
                  response: {
                    usage: {
                      total_tokens: Math.max(16, Math.round(markdown.length / 4)),
                      cost: 0,
                    },
                  },
                }),
                false,
                rng,
                signal,
              );
            }

            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          } catch {
            try {
              controller.close();
            } catch {
              // ignore already closed
            }
          }
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache",
        },
      });
    },
  });

  const baseUrl = `http://${server.hostname}:${server.port}`;

  return {
    url: baseUrl,
    responsesUrl: `${baseUrl}/v1/responses`,
    port: server.port ?? 0,
    getDefaults: () => resolveSimulatorConfig(defaultOverrides),
    setDefaults: (overrides) => {
      defaultOverrides = { ...defaultOverrides, ...overrides };
      return resolveSimulatorConfig(defaultOverrides);
    },
    resetDefaults: () => {
      defaultOverrides = {};
      return resolveSimulatorConfig(defaultOverrides);
    },
    stop: () => {
      void server.stop(true);
    },
  };
}
