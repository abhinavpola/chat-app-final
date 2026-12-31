import type {
  AppState,
  AttachmentItem,
  GateId,
  GateResolution,
  ItemUpsert,
  NodeId,
  PanelId,
  PanelPayload,
  PendingGate,
  QueueItemId,
  RunId,
  RunStopReason,
  SessionUsage,
  SideChat,
  SideChatId,
  Thread,
  ThreadId,
  TurnIds,
} from "./types.ts";

export type AppEvent =
  | {
      readonly type: "THREAD_CREATE";
      readonly threadId: ThreadId;
      readonly title: string;
      readonly adapterId: string;
      readonly modelId: string;
      readonly now: number;
    }
  | { readonly type: "THREAD_SELECT"; readonly threadId: ThreadId }
  | {
      readonly type: "THREAD_RENAME";
      readonly threadId: ThreadId;
      readonly title: string;
      readonly now: number;
    }
  | { readonly type: "THREAD_DELETE"; readonly threadId: ThreadId }
  | {
      readonly type: "THREAD_RESTORE";
      readonly thread: Thread;
      readonly sideChats: readonly SideChat[];
      readonly index: number;
      readonly select?: boolean;
    }
  | { readonly type: "STATE_HYDRATE"; readonly snapshot: AppState }
  | {
      readonly type: "THREAD_SET_EXTERNAL_SESSION";
      readonly threadId: ThreadId;
      readonly externalSessionId: string | null;
    }
  | {
      readonly type: "THREAD_SET_MODEL";
      readonly threadId: ThreadId;
      readonly adapterId: string;
      readonly modelId: string;
    }
  | ({
      readonly type: "MESSAGE_SUBMIT";
      readonly threadId: ThreadId;
      readonly text: string;
      readonly attachments?: readonly AttachmentItem[];
      readonly queueItemId: QueueItemId;
      readonly now: number;
    } & TurnIds)
  | {
      readonly type: "QUEUE_REMOVE";
      readonly threadId: ThreadId;
      readonly queueItemId: QueueItemId;
    }
  | {
      readonly type: "QUEUE_EDIT";
      readonly threadId: ThreadId;
      readonly queueItemId: QueueItemId;
      readonly text: string;
    }
  | { readonly type: "QUEUE_CLEAR"; readonly threadId: ThreadId }
  | {
      readonly type: "MESSAGE_EDIT_AND_FORK";
      readonly threadId: ThreadId;
      readonly targetNodeId: NodeId;
      readonly newText: string;
      readonly attachments?: readonly AttachmentItem[];
      readonly newUserNodeId: NodeId;
      readonly assistantNodeId: NodeId;
      readonly runId: RunId;
      readonly now: number;
    }
  | ({
      readonly type: "MESSAGE_REPLAY";
      readonly threadId: ThreadId;
      readonly targetNodeId: NodeId;
      readonly now: number;
    } & Pick<TurnIds, "assistantNodeId" | "runId">)
  | {
      readonly type: "BRANCH_SWITCH";
      readonly threadId: ThreadId;
      readonly parentId: NodeId | null;
      readonly childId: NodeId;
    }
  | {
      readonly type: "RUN_ITEM_UPSERT";
      readonly threadId: ThreadId;
      readonly runId: RunId;
      readonly upsert: ItemUpsert;
      readonly externalMessageId?: string;
      readonly now: number;
    }
  | { readonly type: "RUN_STOP"; readonly threadId: ThreadId; readonly now: number }
  | {
      readonly type: "RUN_COMPLETE";
      readonly threadId: ThreadId;
      readonly runId: RunId;
      readonly stopReason: RunStopReason;
      readonly nextIds?: TurnIds;
      readonly now: number;
    }
  | {
      readonly type: "RUN_ERROR";
      readonly threadId: ThreadId;
      readonly runId: RunId;
      readonly message: string;
      readonly now: number;
    }
  | { readonly type: "GATE_OPEN"; readonly threadId: ThreadId; readonly gate: PendingGate }
  | {
      readonly type: "GATE_RESOLVE";
      readonly threadId: ThreadId;
      readonly gateId: GateId;
      readonly resolution: GateResolution;
      readonly nextIds?: TurnIds;
      readonly now: number;
    }
  | {
      readonly type: "GATE_CANCELLED_BY_AGENT";
      readonly threadId: ThreadId;
      readonly gateId: GateId;
      readonly nextIds?: TurnIds;
      readonly now: number;
    }
  | ({
      readonly type: "USAGE_PATCH";
      readonly threadId: ThreadId;
    } & Partial<SessionUsage>)
  | {
      readonly type: "SIDE_CHAT_OPEN";
      readonly threadId: ThreadId;
      readonly sideChatId: SideChatId;
      readonly anchorNodeId: NodeId;
      readonly anchorQuote?: string | null;
      readonly now: number;
    }
  | { readonly type: "SIDE_CHAT_CLOSE"; readonly threadId: ThreadId }
  | ({
      readonly type: "SIDE_CHAT_SUBMIT";
      readonly sideChatId: SideChatId;
      readonly text: string;
      readonly now: number;
    } & TurnIds)
  | {
      readonly type: "SIDE_CHAT_UPSERT";
      readonly sideChatId: SideChatId;
      readonly runId: RunId;
      readonly upsert: ItemUpsert;
      readonly now: number;
    }
  | { readonly type: "SIDE_CHAT_STOP"; readonly sideChatId: SideChatId; readonly now: number }
  | {
      readonly type: "SIDE_CHAT_COMPLETE";
      readonly sideChatId: SideChatId;
      readonly runId: RunId;
      readonly stopReason: Extract<RunStopReason, "end_turn" | "cancelled"> | "error";
      readonly errorMessage?: string;
      readonly now: number;
    }
  | {
      readonly type: "PANEL_OPEN";
      readonly panelId: PanelId;
      readonly payload?: PanelPayload | null;
    }
  | { readonly type: "PANEL_CLOSE" };

export type Effect =
  | ({
      readonly type: "START_RUN";
      readonly threadId: ThreadId;
    } & TurnIds)
  | { readonly type: "ABORT_RUN"; readonly threadId: ThreadId; readonly runId: RunId }
  | {
      readonly type: "ANSWER_GATE";
      readonly threadId: ThreadId;
      readonly gateId: GateId;
      readonly resolution: GateResolution;
    }
  | ({
      readonly type: "START_SIDE_CHAT_RUN";
      readonly sideChatId: SideChatId;
      readonly threadId: ThreadId;
      readonly anchorNodeId: NodeId;
    } & TurnIds)
  | {
      readonly type: "ABORT_SIDE_CHAT_RUN";
      readonly sideChatId: SideChatId;
      readonly runId: RunId;
    };

export type ReduceResult = {
  readonly state: AppState;
  readonly effects: readonly Effect[];
};
