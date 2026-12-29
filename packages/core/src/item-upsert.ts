import type { ItemUpsert, MessageItem, MessageNode, PlanItem, ToolCallItem } from "./types.ts";

function patchStreamText(
  prev: string,
  replace: string | null | undefined,
  delta: string | undefined,
): string {
  if (replace !== undefined) return replace ?? "";
  if (delta !== undefined) return prev + delta;
  return prev;
}

function patchNullable<T>(prev: T, incoming: T | null | undefined, fallback: T): T {
  return incoming === undefined ? prev : (incoming ?? fallback);
}

export function applyItemUpsert(
  node: MessageNode,
  upsert: ItemUpsert,
  externalMessageId?: string,
): MessageNode {
  const existing = node.items[upsert.id];

  if (upsert.kind === "plan" && upsert.remove === true) {
    if (existing === undefined) {
      return externalMessageId !== undefined && node.externalId === null
        ? { ...node, externalId: externalMessageId }
        : node;
    }
    const nextItems: Record<string, MessageItem> = { ...node.items };
    delete nextItems[upsert.id];
    return {
      ...node,
      items: nextItems,
      itemOrder: node.itemOrder.filter((itemId) => itemId !== upsert.id),
      externalId: node.externalId ?? externalMessageId ?? null,
    };
  }

  let nextItem: MessageItem;

  switch (upsert.kind) {
    case "text": {
      const prev = existing?.kind === "text" ? existing.text : "";
      nextItem = {
        kind: "text",
        id: upsert.id,
        text: upsert.mode === "append" ? prev + upsert.text : upsert.text,
      };
      break;
    }
    case "reasoning": {
      const prev = existing?.kind === "reasoning" ? existing : null;
      const text =
        upsert.text === undefined
          ? (prev?.text ?? "")
          : upsert.mode === "append"
            ? (prev?.text ?? "") + upsert.text
            : upsert.text;
      nextItem = {
        kind: "reasoning",
        id: upsert.id,
        text,
        summary: upsert.summary ?? prev?.summary ?? "",
        status: upsert.status ?? prev?.status ?? "streaming",
      };
      break;
    }
    case "tool_call": {
      const prev: ToolCallItem | null = existing?.kind === "tool_call" ? existing : null;
      let content = prev?.content ?? [];
      if (upsert.replaceContent !== undefined) {
        content = upsert.replaceContent ?? [];
      } else if (upsert.appendContent !== undefined && upsert.appendContent.length > 0) {
        content = [...content, ...upsert.appendContent];
      }
      nextItem = {
        kind: "tool_call",
        id: upsert.id,
        title: patchNullable(prev?.title ?? "", upsert.title, ""),
        toolKind: patchNullable(prev?.toolKind ?? "other", upsert.toolKind, "other"),
        status: patchNullable(prev?.status ?? "pending", upsert.status, "pending"),
        inputText: patchStreamText(prev?.inputText ?? "", upsert.inputReplace, upsert.inputDelta),
        outputText: patchStreamText(
          prev?.outputText ?? "",
          upsert.outputReplace,
          upsert.outputDelta,
        ),
        content,
        locations: patchNullable(prev?.locations ?? [], upsert.locations, []),
        cancellable: upsert.cancellable ?? prev?.cancellable ?? false,
      };
      break;
    }
    case "terminal": {
      const prev = existing?.kind === "terminal" ? existing : null;
      nextItem = {
        kind: "terminal",
        id: upsert.id,
        command: upsert.command ?? prev?.command ?? "",
        output: patchStreamText(prev?.output ?? "", upsert.outputReplace, upsert.outputDelta),
        exitCode: upsert.exitCode === undefined ? (prev?.exitCode ?? null) : upsert.exitCode,
        signal: upsert.signal === undefined ? (prev?.signal ?? null) : upsert.signal,
        cancellable: upsert.cancellable ?? prev?.cancellable ?? false,
      };
      break;
    }
    case "plan": {
      const planItem: PlanItem =
        upsert.format === "markdown"
          ? {
              kind: "plan",
              id: upsert.id,
              format: "markdown",
              content: upsert.content ?? "",
              path: upsert.path ?? null,
            }
          : {
              kind: "plan",
              id: upsert.id,
              format: "items",
              entries: upsert.entries ?? [],
            };
      nextItem = planItem;
      break;
    }
    case "citation": {
      nextItem = {
        kind: "citation",
        id: upsert.id,
        title: upsert.title,
        url: upsert.url,
        snippet: upsert.snippet,
      };
      break;
    }
    case "subagent": {
      const prev = existing?.kind === "subagent" ? existing : null;
      nextItem = {
        kind: "subagent",
        id: upsert.id,
        sessionId: upsert.sessionId,
        title: upsert.title ?? prev?.title ?? "",
        state: upsert.state ?? prev?.state ?? "running",
        cancellable: upsert.cancellable ?? prev?.cancellable ?? false,
      };
      break;
    }
    case "notice": {
      nextItem = {
        kind: "notice",
        id: upsert.id,
        level: upsert.level,
        message: upsert.message,
      };
      break;
    }
    case "attachment": {
      nextItem = {
        kind: "attachment",
        id: upsert.id,
        name: upsert.name,
        mimeType: upsert.mimeType,
        uri: upsert.uri,
        sizeBytes: upsert.sizeBytes ?? null,
      };
      break;
    }
    default: {
      upsert satisfies never;
      throw new Error("Unhandled item upsert kind");
    }
  }

  return {
    ...node,
    items: { ...node.items, [upsert.id]: nextItem },
    itemOrder: existing === undefined ? [...node.itemOrder, upsert.id] : node.itemOrder,
    externalId: node.externalId ?? externalMessageId ?? null,
  };
}
