import * as acp from "@agentclientprotocol/sdk/experimental/v2/unstable";
import type { PermissionOption } from "@chat/core/types";

export type AcpSessionMetaEvent =
  | {
      readonly type: "available_commands";
      readonly sessionId: string;
      readonly commands: readonly acp.AvailableCommand[];
    }
  | {
      readonly type: "config_options";
      readonly sessionId: string;
      readonly options: readonly acp.SessionConfigOption[];
    }
  | {
      readonly type: "session_info";
      readonly sessionId: string;
      readonly title?: string | null;
      readonly updatedAt?: string | null;
    }
  | {
      readonly type: "prompt_suggestions";
      readonly sessionId: string;
      readonly suggestions: readonly acp.PromptSuggestion[];
    }
  | { readonly type: "cursor"; readonly sessionId: string; readonly cursor: acp.CursorUpdate }
  | {
      readonly type: "session_rewound";
      readonly sessionId: string;
      readonly update: acp.SessionRewound;
    }
  | {
      readonly type: "background_work";
      readonly sessionId: string;
      readonly background: readonly acp.BackgroundWork[] | null;
    }
  | { readonly type: "auth_status"; readonly params: acp.AuthStatusUpdateNotification }
  | { readonly type: "quota_status"; readonly params: acp.QuotaStatusUpdateNotification };

export function mapPermissionOptionKind(kind: string): PermissionOption["kind"] {
  switch (kind) {
    case "allow_once":
    case "allow_always":
    case "reject_once":
    case "reject_always":
      return kind;
    default:
      return "other";
  }
}

export function extractStateBackground(
  update: acp.StateUpdate,
): readonly acp.BackgroundWork[] | null | undefined {
  if (
    acp.StateUpdate.isRunning(update) ||
    acp.StateUpdate.isIdle(update) ||
    acp.StateUpdate.isRequiresAction(update) ||
    acp.StateUpdate.isUnknown(update)
  ) {
    return update.background;
  }
  return undefined;
}

export function isBackgroundPermission(
  background: readonly acp.BackgroundWork[] | null,
  params: acp.RequestPermissionRequest,
): boolean {
  if (background === null || params.subject === undefined || params.subject === null) {
    return false;
  }
  if (acp.RequestPermissionSubject.isToolCall(params.subject)) {
    const tcId = params.subject.toolCall.toolCallId;
    return background.some((b) => acp.BackgroundWork.isToolCall(b) && b.toolCallId === tcId);
  }
  if (acp.RequestPermissionSubject.isCommand(params.subject)) {
    const { toolCallId, terminalId } = params.subject;
    return background.some(
      (b) =>
        (acp.BackgroundWork.isToolCall(b) &&
          toolCallId !== undefined &&
          b.toolCallId === toolCallId) ||
        (acp.BackgroundWork.isTerminal(b) &&
          terminalId !== undefined &&
          b.terminalId === terminalId),
    );
  }
  return false;
}

export function decodeAcpMetaUpdate(
  sessionId: string,
  update: acp.SessionUpdate,
): AcpSessionMetaEvent | null {
  if (acp.SessionUpdate.isAvailableCommandsUpdate(update)) {
    return { type: "available_commands", sessionId, commands: update.availableCommands };
  }
  if (acp.SessionUpdate.isConfigOptionUpdate(update)) {
    return { type: "config_options", sessionId, options: update.configOptions };
  }
  if (acp.SessionUpdate.isSessionInfoUpdate(update)) {
    return { type: "session_info", sessionId, title: update.title, updatedAt: update.updatedAt };
  }
  if (acp.SessionUpdate.isPromptSuggestionsUpdate(update)) {
    return { type: "prompt_suggestions", sessionId, suggestions: update.suggestions };
  }
  if (acp.SessionUpdate.isCursorUpdate(update)) {
    return { type: "cursor", sessionId, cursor: update };
  }
  if (acp.SessionUpdate.isSessionRewound(update)) {
    return { type: "session_rewound", sessionId, update };
  }
  return null;
}
