import * as acp from "@agentclientprotocol/sdk/experimental/v2/unstable";
import type { AdapterEvent } from "@chat/core/contracts";
import type {
  DiffChangeItem,
  PlanStep,
  ToolCallContentEntry,
  ToolCallStatus,
} from "@chat/core/types";
import { decodeBase64Utf8, definedValues } from "@chat/core/primitives";

function stringifyUnknown(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function extractTextFromContentBlock(block: acp.ContentBlock): string {
  if (acp.ContentBlock.isText(block)) {
    return block.text;
  }
  if (acp.ContentBlock.isResourceLink(block)) {
    return `[${block.name}](${block.uri})`;
  }
  if (acp.ContentBlock.isResource(block)) {
    const res = block.resource;
    if ("text" in res && typeof res.text === "string") {
      return res.text;
    }
    return `[Resource: ${res.uri}]`;
  }
  if (acp.ContentBlock.isImage(block)) {
    return `[Image: ${block.mimeType}]`;
  }
  if (acp.ContentBlock.isAudio(block)) {
    return `[Audio: ${block.mimeType}]`;
  }
  if (acp.ContentBlock.isSkill(block)) {
    return `[Skill: ${block.name}]`;
  }
  return "";
}

function decodeDiffChange(change: acp.DiffChange, patchText: string | null): DiffChangeItem | null {
  if (acp.DiffChange.isAdd(change)) {
    return { path: change.path, operation: "add", patch: patchText };
  }
  if (acp.DiffChange.isDelete(change)) {
    return { path: change.path, operation: "delete", patch: patchText };
  }
  if (acp.DiffChange.isModify(change)) {
    return { path: change.path, operation: "modify", patch: patchText };
  }
  if (acp.DiffChange.isMove(change)) {
    return { path: change.path, oldPath: change.oldPath, operation: "move", patch: patchText };
  }
  if (acp.DiffChange.isCopy(change)) {
    return { path: change.path, oldPath: change.oldPath, operation: "copy", patch: patchText };
  }
  return null;
}

function decodeToolCallContent(content: acp.ToolCallContent): ToolCallContentEntry[] {
  if (acp.ToolCallContent.isContent(content)) {
    return [{ type: "text", text: extractTextFromContentBlock(content.content) }];
  }
  if (acp.ToolCallContent.isDiff(content)) {
    const patchText = content.patch?.text ?? null;
    const entries: ToolCallContentEntry[] = [];
    for (const change of content.changes) {
      const decoded = decodeDiffChange(change, patchText);
      if (decoded !== null) {
        entries.push({ type: "diff", diff: decoded });
      }
    }
    return entries;
  }
  if (acp.ToolCallContent.isTerminal(content)) {
    return [{ type: "terminal", terminalId: content.terminalId }];
  }
  return [];
}

function normalizeToolStatus(status: string | null | undefined): ToolCallStatus | null | undefined {
  if (status === undefined) return undefined;
  if (status === null) return null;
  switch (status) {
    case "pending":
    case "in_progress":
    case "paused":
    case "completed":
    case "failed":
    case "cancelled":
      return status;
    default:
      return "in_progress";
  }
}

function normalizePlanStatus(status: string): PlanStep["status"] {
  switch (status) {
    case "pending":
    case "in_progress":
    case "completed":
    case "failed":
    case "cancelled":
      return status;
    default:
      return "pending";
  }
}

function normalizePlanPriority(priority: string): PlanStep["priority"] {
  switch (priority) {
    case "low":
    case "medium":
    case "high":
      return priority;
    default:
      return "medium";
  }
}

function decodeIdleStopReason(
  stateUpdate: acp.IdleStateUpdate,
): Extract<AdapterEvent, { type: "complete" | "error" }> {
  if (acp.IdleStateUpdate.isCancelled(stateUpdate)) {
    return { type: "complete", stopReason: "cancelled" };
  }
  if (
    acp.IdleStateUpdate.isMaxTokens(stateUpdate) ||
    acp.IdleStateUpdate.isMaxTurnRequests(stateUpdate)
  ) {
    return { type: "complete", stopReason: "max_tokens" };
  }
  if (acp.IdleStateUpdate.isRefusal(stateUpdate)) {
    return { type: "complete", stopReason: "refusal" };
  }
  if (acp.IdleStateUpdate.isError(stateUpdate)) {
    return {
      type: "error",
      message: stateUpdate.error?.message ?? "Agent stopped with an error",
    };
  }
  return { type: "complete", stopReason: "end_turn" };
}

export type DecodedSessionUpdate = {
  readonly events: readonly AdapterEvent[];
  readonly idleReached: boolean;
  readonly isReplayComplete: boolean;
};

export function decodeAcpSessionUpdate(update: acp.SessionUpdate): DecodedSessionUpdate {
  const events: AdapterEvent[] = [];
  let idleReached = false;
  let isReplayComplete = false;

  if (acp.SessionUpdate.isAgentMessageChunk(update)) {
    const text = extractTextFromContentBlock(update.content);
    if (text.length > 0) {
      events.push({
        type: "item_upsert",
        externalMessageId: update.messageId,
        upsert: {
          kind: "text",
          id: `msg:${update.messageId}`,
          mode: "append",
          text,
        },
      });
    }
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isAgentMessage(update)) {
    if (update.content !== undefined) {
      const text =
        update.content === null ? "" : update.content.map(extractTextFromContentBlock).join("");
      events.push({
        type: "item_upsert",
        externalMessageId: update.messageId,
        upsert: {
          kind: "text",
          id: `msg:${update.messageId}`,
          mode: "replace",
          text,
        },
      });
    }
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isAgentThoughtChunk(update)) {
    const text = extractTextFromContentBlock(update.content);
    if (text.length > 0) {
      events.push({
        type: "item_upsert",
        upsert: {
          kind: "reasoning",
          id: `thought:${update.messageId}`,
          mode: "append",
          text,
          status: "streaming",
        },
      });
    }
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isAgentThought(update)) {
    if (update.content !== undefined) {
      const text =
        update.content === null ? "" : update.content.map(extractTextFromContentBlock).join("");
      events.push({
        type: "item_upsert",
        upsert: {
          kind: "reasoning",
          id: `thought:${update.messageId}`,
          mode: "replace",
          text,
          status: "completed",
        },
      });
    }
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isToolCallUpdate(update)) {
    const decodedContent =
      update.content === undefined
        ? undefined
        : update.content === null
          ? null
          : update.content.flatMap(decodeToolCallContent);

    const locations =
      update.locations === undefined
        ? undefined
        : update.locations === null
          ? null
          : update.locations.map((loc) =>
              loc.line !== undefined && loc.line !== null ? `${loc.path}:${loc.line}` : loc.path,
            );

    const title =
      update.title !== undefined
        ? update.title
        : update.name !== undefined
          ? update.name
          : undefined;

    events.push({
      type: "item_upsert",
      upsert: definedValues({
        kind: "tool_call" as const,
        id: `tc:${update.toolCallId}`,
        title,
        toolKind: update.kind,
        status: update.status !== undefined ? normalizeToolStatus(update.status) : undefined,
        inputReplace:
          update.rawInput === undefined
            ? undefined
            : update.rawInput === null
              ? null
              : stringifyUnknown(update.rawInput),
        outputReplace:
          update.rawOutput === undefined
            ? undefined
            : update.rawOutput === null
              ? null
              : stringifyUnknown(update.rawOutput),
        replaceContent: decodedContent,
        locations,
        cancellable:
          update.capabilities !== undefined ? Boolean(update.capabilities?.cancel) : undefined,
      }),
    });
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isToolCallContentChunk(update)) {
    const entries = decodeToolCallContent(update.content);
    if (entries.length > 0) {
      events.push({
        type: "item_upsert",
        upsert: {
          kind: "tool_call",
          id: `tc:${update.toolCallId}`,
          appendContent: entries,
        },
      });
    }
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isTerminalUpdate(update)) {
    const outputReplace =
      update.output === undefined
        ? undefined
        : update.output === null
          ? null
          : decodeBase64Utf8(update.output.data);

    events.push({
      type: "item_upsert",
      upsert: definedValues({
        kind: "terminal" as const,
        id: `term:${update.terminalId}`,
        command: update.command ?? undefined,
        outputReplace,
        exitCode:
          update.exitStatus !== undefined ? (update.exitStatus?.exitCode ?? null) : undefined,
        signal: update.exitStatus !== undefined ? (update.exitStatus?.signal ?? null) : undefined,
        cancellable:
          update.capabilities !== undefined ? Boolean(update.capabilities?.cancel) : undefined,
      }),
    });
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isTerminalOutputChunk(update)) {
    const delta = decodeBase64Utf8(update.data);
    if (delta.length > 0) {
      events.push({
        type: "item_upsert",
        upsert: {
          kind: "terminal",
          id: `term:${update.terminalId}`,
          outputDelta: delta,
        },
      });
    }
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isPlanUpdate(update)) {
    const plan = update.plan;
    if (acp.PlanUpdateContent.isItems(plan)) {
      events.push({
        type: "item_upsert",
        upsert: {
          kind: "plan",
          id: `plan:${plan.planId}`,
          format: "items",
          entries: plan.entries.map((entry, idx) => ({
            id: `${plan.planId}:${idx}`,
            content: entry.content,
            status: normalizePlanStatus(entry.status),
            priority: normalizePlanPriority(entry.priority),
          })),
        },
      });
    } else if (acp.PlanUpdateContent.isMarkdown(plan)) {
      events.push({
        type: "item_upsert",
        upsert: {
          kind: "plan",
          id: `plan:${plan.planId}`,
          format: "markdown",
          content: plan.content,
          path: plan.path ?? null,
        },
      });
    }
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isPlanRemoved(update)) {
    events.push({
      type: "item_upsert",
      upsert: {
        kind: "plan",
        id: `plan:${update.planId}`,
        remove: true,
      },
    });
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isUsageUpdate(update)) {
    events.push(
      definedValues({
        type: "usage" as const,
        usedTokens: update.used,
        contextSize: update.size,
        costUsd:
          update.cost === undefined ? undefined : update.cost === null ? null : update.cost.amount,
      }),
    );
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isSubagentUpdate(update)) {
    const subState: "idle" | "running" =
      update.state !== undefined && update.state !== null && acp.StateUpdate.isIdle(update.state)
        ? "idle"
        : "running";
    events.push({
      type: "item_upsert",
      upsert: definedValues({
        kind: "subagent" as const,
        id: `sub:${update.sessionId}`,
        sessionId: update.sessionId,
        title: update.title !== undefined ? (update.title ?? "") : undefined,
        state: subState,
        cancellable:
          update.capabilities !== undefined ? Boolean(update.capabilities?.cancel) : undefined,
      }),
    });
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isNotice(update)) {
    const level =
      update.severity === "error" || update.severity === "warning" ? update.severity : "info";
    const message =
      update.description !== undefined && update.description !== null
        ? `${update.title}: ${update.description}`
        : update.title;
    events.push({
      type: "item_upsert",
      upsert: {
        kind: "notice",
        id: `notice:${update.title}`,
        level,
        message,
      },
    });
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isCompactionUpdate(update)) {
    const summary =
      update.summary !== undefined && update.summary !== null
        ? update.summary.map(extractTextFromContentBlock).join("")
        : "";
    const status = update.status ?? "in_progress";
    events.push({
      type: "item_upsert",
      upsert: {
        kind: "notice",
        id: `compact:${update.compactionId}`,
        level: status === "failed" ? "error" : "info",
        message: update.error ?? (summary.length > 0 ? summary : `Context compaction (${status})`),
      },
    });
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isStateUpdate(update)) {
    if (acp.StateUpdate.isIdle(update)) {
      idleReached = true;
      events.push(decodeIdleStopReason(update));
    }
    return { events, idleReached, isReplayComplete };
  }

  if (acp.SessionUpdate.isReplayComplete(update)) {
    isReplayComplete = true;
    return { events, idleReached, isReplayComplete };
  }

  return { events, idleReached, isReplayComplete };
}
