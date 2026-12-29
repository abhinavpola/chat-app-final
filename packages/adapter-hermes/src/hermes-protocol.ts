import typia from "typia";
import type { AdapterEvent } from "@chat/core/contracts";
import type { MessageNode, MessageRole, PermissionOption } from "@chat/core/types";

export type HermesInputPart =
  | { readonly type: "input_text"; readonly text: string }
  | { readonly type: "input_image"; readonly image_url: string }
  | { readonly type: "input_file"; readonly filename: string; readonly file_data: string };

export type HermesInputMessage = {
  readonly role: MessageRole;
  readonly content: string | readonly HermesInputPart[];
};

export type HermesBrowserSandboxEvent = {
  readonly active: boolean;
  readonly url: string;
  readonly leaseExpiresAt?: string;
  readonly leaseLabel?: string;
};

type HermesRunCreatedWire = {
  readonly id?: string;
  readonly run_id?: string;
  readonly session_id?: string;
};

type HermesWireEvent = {
  readonly type: string;
  readonly item_id?: string;
  readonly id?: string;
  readonly delta?: string;
  readonly text?: string;
  readonly summary?: string;
  readonly title?: string;
  readonly tool_kind?: string;
  readonly status?: string;
  readonly output?: string;
  readonly url?: string;
  readonly snippet?: string;
  readonly gate_id?: string;
  readonly description?: string;
  readonly message?: string;
  readonly mode?: string;
  readonly schema?: Readonly<Record<string, unknown>>;
  readonly options?: readonly {
    readonly id: string;
    readonly label: string;
    readonly kind?: PermissionOption["kind"];
  }[];
  readonly active?: boolean;
  readonly lease_expires_at?: string;
  readonly lease_label?: string;
  readonly usage?: {
    readonly total_tokens?: number;
    readonly context_size?: number;
    readonly cost?: number;
  };
  readonly error?: string | { readonly message?: string };
};

const isRunCreated = typia.createIs<HermesRunCreatedWire>();
const isHermesWireEvent = typia.createIs<HermesWireEvent>();

export function parseRunCreated(raw: unknown): { runId: string; sessionId: string | null } | null {
  if (!isRunCreated(raw)) return null;
  const runId = raw.id ?? raw.run_id;
  if (runId === undefined || runId.length === 0) return null;
  return { runId, sessionId: raw.session_id ?? null };
}

export function serializeHermesInput(
  messages: readonly MessageNode[],
  systemPrompt?: string,
): readonly HermesInputMessage[] {
  const input: HermesInputMessage[] = [];
  if (systemPrompt !== undefined && systemPrompt.length > 0) {
    input.push({ role: "system", content: systemPrompt });
  }
  for (const node of messages) {
    if (node.status === "streaming") continue;
    const textParts: string[] = [];
    const attachments: HermesInputPart[] = [];
    for (const itemId of node.itemOrder) {
      const item = node.items[itemId];
      if (item === undefined) continue;
      if (item.kind === "text" && item.text.length > 0) {
        textParts.push(item.text);
      } else if (item.kind === "attachment" && item.uri.length > 0) {
        if (item.mimeType.startsWith("image/")) {
          attachments.push({ type: "input_image", image_url: item.uri });
        } else {
          attachments.push({ type: "input_file", filename: item.name, file_data: item.uri });
        }
      }
    }
    const joined = textParts.join("\n");
    if (attachments.length > 0) {
      const parts: HermesInputPart[] = [];
      if (joined.length > 0) parts.push({ type: "input_text", text: joined });
      parts.push(...attachments);
      input.push({ role: node.role, content: parts });
    } else if (joined.length > 0) {
      input.push({ role: node.role, content: joined });
    }
  }
  return input;
}

export type DecodedHermesFrame = {
  readonly events: readonly AdapterEvent[];
  readonly sandbox?: HermesBrowserSandboxEvent;
  readonly terminal: boolean;
};

export function decodeHermesRunEvent(
  rawData: string,
  eventName: string | null,
  sessionId: string,
): DecodedHermesFrame {
  if (rawData === "[DONE]") {
    return { events: [{ type: "complete", stopReason: "end_turn" }], terminal: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    return { events: [], terminal: false };
  }
  if (!isHermesWireEvent(parsed)) {
    return { events: [], terminal: false };
  }
  const kind = parsed.type || eventName || "";
  const itemId = parsed.item_id ?? parsed.id ?? "hermes_text";

  switch (kind) {
    case "text.delta":
    case "response.output_text.delta": {
      const delta = parsed.delta ?? parsed.text ?? "";
      return {
        events:
          delta.length > 0
            ? [
                {
                  type: "item_upsert",
                  upsert: { kind: "text", id: itemId, mode: "append", text: delta },
                },
              ]
            : [],
        terminal: false,
      };
    }

    case "reasoning.delta":
    case "response.reasoning_summary_text.delta": {
      const delta = parsed.delta ?? parsed.text ?? "";
      return {
        events: [
          {
            type: "item_upsert",
            upsert: {
              kind: "reasoning",
              id: itemId,
              mode: "append",
              text: delta,
              status: "streaming",
            },
          },
        ],
        terminal: false,
      };
    }

    case "reasoning.done":
    case "response.reasoning_summary_text.done":
      return {
        events: [
          {
            type: "item_upsert",
            upsert: {
              kind: "reasoning",
              id: itemId,
              mode: "append",
              status: "completed",
              summary: parsed.summary ?? "Thought",
            },
          },
        ],
        terminal: false,
      };

    case "tool.started":
    case "tool.delta":
    case "tool.completed": {
      const status =
        kind === "tool.completed"
          ? parsed.status === "failed"
            ? "failed"
            : "completed"
          : "in_progress";
      return {
        events: [
          {
            type: "item_upsert",
            upsert: {
              kind: "tool_call",
              id: itemId,
              title: parsed.title ?? "tool",
              toolKind: parsed.tool_kind ?? "execute",
              status,
              outputReplace: parsed.output,
            },
          },
        ],
        terminal: false,
      };
    }

    case "citation": {
      if (parsed.url === undefined) return { events: [], terminal: false };
      return {
        events: [
          {
            type: "item_upsert",
            upsert: {
              kind: "citation",
              id: itemId,
              title: parsed.title ?? parsed.url,
              url: parsed.url,
              snippet: parsed.snippet ?? "",
            },
          },
        ],
        terminal: false,
      };
    }

    case "approval.required": {
      const gateId = parsed.gate_id ?? parsed.id ?? "hermes_approval";
      const options: PermissionOption[] = (
        parsed.options ?? [
          { id: "allow_once", label: "Approve", kind: "allow_once" },
          { id: "reject_once", label: "Decline", kind: "reject_once" },
        ]
      ).map((o) => ({
        id: o.id,
        label: o.label,
        kind: o.kind ?? "other",
      }));
      return {
        events: [
          {
            type: "gate_open",
            gate: {
              kind: "permission",
              id: gateId,
              sessionId,
              title: parsed.title ?? "Approval required",
              description: parsed.description ?? "",
              options,
              background: false,
            },
          },
        ],
        terminal: false,
      };
    }

    case "elicitation.required": {
      const gateId = parsed.gate_id ?? parsed.id ?? "hermes_elicit";
      return {
        events: [
          {
            type: "gate_open",
            gate: {
              kind: "elicitation",
              id: gateId,
              sessionId,
              mode: parsed.mode === "url" ? "url" : "form",
              message: parsed.message ?? parsed.title ?? "Input required",
              url: parsed.url ?? null,
              schema: parsed.schema ?? null,
            },
          },
        ],
        terminal: false,
      };
    }

    case "browser.sandbox":
      return {
        events: [],
        sandbox: {
          active: parsed.active ?? true,
          url: parsed.url ?? "",
          leaseExpiresAt: parsed.lease_expires_at,
          leaseLabel: parsed.lease_label,
        },
        terminal: false,
      };

    case "usage":
      return {
        events:
          parsed.usage?.total_tokens !== undefined
            ? [
                {
                  type: "usage",
                  usedTokens: parsed.usage.total_tokens,
                  contextSize: parsed.usage.context_size,
                  costUsd: parsed.usage.cost,
                },
              ]
            : [],
        terminal: false,
      };

    case "run.completed":
    case "response.completed": {
      const out: AdapterEvent[] = [];
      if (parsed.usage?.total_tokens !== undefined) {
        out.push({
          type: "usage",
          usedTokens: parsed.usage.total_tokens,
          contextSize: parsed.usage.context_size,
          costUsd: parsed.usage.cost,
        });
      }
      out.push({ type: "complete", stopReason: "end_turn" });
      return { events: out, terminal: true };
    }

    case "run.cancelled":
      return { events: [{ type: "complete", stopReason: "cancelled" }], terminal: true };

    case "run.failed":
    case "error": {
      const msg =
        typeof parsed.error === "string"
          ? parsed.error
          : (parsed.error?.message ?? parsed.message ?? "Hermes run failed");
      return { events: [{ type: "error", message: msg }], terminal: true };
    }

    default:
      return { events: [], terminal: false };
  }
}
