import type { AdapterEvent } from "@chat/core/contracts";
import type { MessageNode, MessageRole } from "@chat/core/types";
import { definedValues } from "@chat/core/primitives";
import typia from "typia";

export type ResponsesInputContentPart =
  | { readonly type: "input_text"; readonly text: string }
  | { readonly type: "input_image"; readonly image_url: string }
  | { readonly type: "input_file"; readonly filename: string; readonly file_data: string };

export type ResponsesInputMessage = {
  readonly role: MessageRole;
  readonly content: string | readonly ResponsesInputContentPart[];
};

type ResponsesWireOutputItem = {
  readonly id?: string;
  readonly type: string;
  readonly name?: string;
  readonly arguments?: string;
  readonly status?: string;
};

type ResponsesWireUsage = {
  readonly total_tokens?: number;
  readonly cost?: number;
};

type ResponsesWireEvent =
  | {
      readonly type: "response.output_text.delta";
      readonly item_id?: string;
      readonly delta: string;
    }
  | {
      readonly type: "response.output_text.done";
      readonly item_id?: string;
      readonly text?: string;
    }
  | {
      readonly type: "response.reasoning_text.delta" | "response.reasoning_summary_text.delta";
      readonly item_id?: string;
      readonly delta: string;
    }
  | {
      readonly type: "response.reasoning_text.done" | "response.reasoning_summary_text.done";
      readonly item_id?: string;
      readonly text?: string;
    }
  | {
      readonly type: "response.output_item.added";
      readonly output_index?: number;
      readonly item: ResponsesWireOutputItem;
    }
  | {
      readonly type: "response.output_item.done";
      readonly item: ResponsesWireOutputItem;
    }
  | {
      readonly type: "response.function_call_arguments.delta";
      readonly item_id: string;
      readonly delta: string;
    }
  | {
      readonly type: "response.function_call_arguments.done";
      readonly item_id: string;
      readonly arguments?: string;
    }
  | {
      readonly type: "response.output_text.annotation.added";
      readonly item_id?: string;
      readonly annotation_index?: number;
      readonly annotation: {
        readonly type: string;
        readonly url?: string;
        readonly title?: string;
      };
    }
  | {
      readonly type: "response.completed";
      readonly response?: { readonly usage?: ResponsesWireUsage };
    }
  | {
      readonly type: "response.incomplete";
      readonly response?: { readonly incomplete_details?: { readonly reason?: string } };
    }
  | {
      readonly type: "response.failed";
      readonly response?: { readonly error?: { readonly message?: string } };
    }
  | {
      readonly type: "error";
      readonly message?: string;
      readonly error?: { readonly message?: string };
    };

const parseWireEvent = typia.json.createIsParse<ResponsesWireEvent>();

export function serializeMessagesToResponsesInput(
  messages: readonly MessageNode[],
  systemPrompt?: string,
): ResponsesInputMessage[] {
  const input: ResponsesInputMessage[] = [];
  if (systemPrompt !== undefined && systemPrompt.length > 0) {
    input.push({ role: "system", content: systemPrompt });
  }
  for (const node of messages) {
    if (node.status === "streaming") continue;
    const textParts: string[] = [];
    const attachmentParts: ResponsesInputContentPart[] = [];
    for (const itemId of node.itemOrder) {
      const item = node.items[itemId];
      if (item === undefined) continue;
      if (item.kind === "text" && item.text.length > 0) {
        textParts.push(item.text);
      } else if (item.kind === "attachment" && item.uri !== undefined && item.uri.length > 0) {
        if (item.mimeType.startsWith("image/")) {
          attachmentParts.push({ type: "input_image", image_url: item.uri });
        } else {
          attachmentParts.push({
            type: "input_file",
            filename: item.name,
            file_data: item.uri,
          });
        }
      }
    }
    const joined = textParts.join("\n");
    if (attachmentParts.length > 0) {
      const parts: ResponsesInputContentPart[] = [];
      if (joined.length > 0) parts.push({ type: "input_text", text: joined });
      parts.push(...attachmentParts);
      input.push({ role: node.role, content: parts });
    } else if (joined.length > 0) {
      input.push({ role: node.role, content: joined });
    }
  }
  return input;
}

export function decodeResponsesSseData(jsonData: string): AdapterEvent[] {
  let wire: ResponsesWireEvent | null;
  try {
    wire = parseWireEvent(jsonData);
  } catch {
    return [];
  }
  if (wire === null || wire === undefined) {
    return [];
  }

  switch (wire.type) {
    case "response.output_text.delta": {
      if (wire.delta.length === 0) return [];
      return [
        {
          type: "item_upsert",
          upsert: {
            kind: "text",
            id: wire.item_id ?? "text_0",
            mode: "append",
            text: wire.delta,
          },
        },
      ];
    }

    case "response.output_text.done": {
      if (wire.text === undefined) return [];
      return [
        {
          type: "item_upsert",
          upsert: {
            kind: "text",
            id: wire.item_id ?? "text_0",
            mode: "replace",
            text: wire.text,
          },
        },
      ];
    }

    case "response.reasoning_text.delta":
    case "response.reasoning_summary_text.delta": {
      if (wire.delta.length === 0) return [];
      return [
        {
          type: "item_upsert",
          upsert: {
            kind: "reasoning",
            id: wire.item_id ?? "reasoning_0",
            mode: "append",
            text: wire.delta,
            status: "streaming",
          },
        },
      ];
    }

    case "response.reasoning_text.done":
    case "response.reasoning_summary_text.done": {
      return [
        {
          type: "item_upsert",
          upsert: definedValues({
            kind: "reasoning" as const,
            id: wire.item_id ?? "reasoning_0",
            mode: "replace" as const,
            text: wire.text,
            status: "completed" as const,
          }),
        },
      ];
    }

    case "response.output_item.added": {
      const itemId = wire.item.id ?? `item_${String(wire.output_index ?? 0)}`;
      if (wire.item.type === "function_call") {
        return [
          {
            type: "item_upsert",
            upsert: {
              kind: "tool_call",
              id: itemId,
              title: wire.item.name ?? "tool_call",
              toolKind: "function",
              status: "in_progress",
              inputReplace: wire.item.arguments ?? "",
            },
          },
        ];
      }
      if (wire.item.type === "web_search_call") {
        return [
          {
            type: "item_upsert",
            upsert: {
              kind: "tool_call",
              id: itemId,
              title: "Web search",
              toolKind: "search",
              status: "in_progress",
            },
          },
        ];
      }
      if (wire.item.type === "reasoning") {
        return [
          {
            type: "item_upsert",
            upsert: {
              kind: "reasoning",
              id: itemId,
              mode: "append",
              text: "",
              status: "streaming",
            },
          },
        ];
      }
      return [];
    }

    case "response.function_call_arguments.delta": {
      return [
        {
          type: "item_upsert",
          upsert: { kind: "tool_call", id: wire.item_id, inputDelta: wire.delta },
        },
      ];
    }

    case "response.function_call_arguments.done": {
      return [
        {
          type: "item_upsert",
          upsert: definedValues({
            kind: "tool_call" as const,
            id: wire.item_id,
            inputReplace: wire.arguments,
            status: "completed" as const,
          }),
        },
      ];
    }

    case "response.output_item.done": {
      const itemId = wire.item.id;
      if (itemId === undefined) return [];
      if (wire.item.type === "reasoning") {
        return [
          {
            type: "item_upsert",
            upsert: { kind: "reasoning", id: itemId, mode: "append", status: "completed" },
          },
        ];
      }
      if (wire.item.type === "function_call" || wire.item.type === "web_search_call") {
        return [
          {
            type: "item_upsert",
            upsert: {
              kind: "tool_call",
              id: itemId,
              status: wire.item.status === "failed" ? "failed" : "completed",
            },
          },
        ];
      }
      return [];
    }

    case "response.output_text.annotation.added": {
      if (wire.annotation.type !== "url_citation") return [];
      const url = wire.annotation.url ?? "";
      const title = wire.annotation.title ?? url;
      const idx = String(wire.annotation_index ?? url);
      const itemId = wire.item_id ?? "text_0";
      return [
        {
          type: "item_upsert",
          upsert: {
            kind: "citation",
            id: `${itemId}:cite:${idx}`,
            title,
            url,
            snippet: "",
          },
        },
      ];
    }

    case "response.completed": {
      const events: AdapterEvent[] = [];
      const usage = wire.response?.usage;
      if (usage !== undefined) {
        events.push(
          definedValues({
            type: "usage" as const,
            usedTokens: usage.total_tokens,
            costUsd: usage.cost,
          }),
        );
      }
      events.push({ type: "complete", stopReason: "end_turn" });
      return events;
    }

    case "response.incomplete": {
      const reason = wire.response?.incomplete_details?.reason;
      return [
        {
          type: "complete",
          stopReason: reason === "content_filter" ? "refusal" : "max_tokens",
        },
      ];
    }

    case "response.failed": {
      return [
        {
          type: "error",
          message: wire.response?.error?.message ?? "Response failed",
        },
      ];
    }

    case "error": {
      return [
        {
          type: "error",
          message: wire.message ?? wire.error?.message ?? "Stream error",
        },
      ];
    }

    default: {
      wire satisfies never;
      return [];
    }
  }
}
