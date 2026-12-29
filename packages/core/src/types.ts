export type ThreadId = string;
export type NodeId = string;
export type ItemId = string;
export type RunId = string;
export type GateId = string;
export type QueueItemId = string;
export type SideChatId = string;
export type PlanId = string;
export type PanelId = string;

export const ROOT_PARENT_KEY = "__root__";

export type MessageRole = "system" | "user" | "assistant";

export type TextItem = {
  readonly kind: "text";
  readonly id: ItemId;
  readonly text: string;
};

export type ReasoningItem = {
  readonly kind: "reasoning";
  readonly id: ItemId;
  readonly text: string;
  readonly summary: string;
  readonly status: "streaming" | "completed";
};

export type DiffOperation = "add" | "modify" | "delete" | "move" | "copy";

export type DiffChangeItem = {
  readonly path: string;
  readonly oldPath?: string;
  readonly operation: DiffOperation;
  readonly patch?: string | null;
  readonly oldText?: string | null;
  readonly newText?: string | null;
};

export type ToolCallStatus =
  "pending" | "in_progress" | "paused" | "completed" | "failed" | "cancelled";

export type ToolCallContentEntry =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "diff"; readonly diff: DiffChangeItem }
  | { readonly type: "terminal"; readonly terminalId: string }
  | {
      readonly type: "resource";
      readonly uri: string;
      readonly name: string;
      readonly mimeType?: string;
    };

export type ToolCallItem = {
  readonly kind: "tool_call";
  readonly id: ItemId;
  readonly title: string;
  readonly toolKind: string;
  readonly status: ToolCallStatus;
  readonly inputText: string;
  readonly outputText: string;
  readonly content: readonly ToolCallContentEntry[];
  readonly locations: readonly string[];
  readonly cancellable: boolean;
};

export type TerminalItem = {
  readonly kind: "terminal";
  readonly id: ItemId;
  readonly command: string;
  readonly output: string;
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly cancellable: boolean;
};

export type PlanStep = {
  readonly id: string;
  readonly content: string;
  readonly status: Exclude<ToolCallStatus, "paused">;
  readonly priority: "low" | "medium" | "high";
};

export type PlanItem =
  | {
      readonly kind: "plan";
      readonly id: PlanId;
      readonly format: "items";
      readonly entries: readonly PlanStep[];
    }
  | {
      readonly kind: "plan";
      readonly id: PlanId;
      readonly format: "markdown";
      readonly content: string;
      readonly path: string | null;
    };

export type CitationItem = {
  readonly kind: "citation";
  readonly id: ItemId;
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
};

export type SubagentItem = {
  readonly kind: "subagent";
  readonly id: ItemId;
  readonly sessionId: string;
  readonly title: string;
  readonly state: "idle" | "running" | "error";
  readonly cancellable: boolean;
};

export type NoticeItem = {
  readonly kind: "notice";
  readonly id: ItemId;
  readonly level: "info" | "warning" | "error";
  readonly message: string;
};

export type AttachmentItem = {
  readonly kind: "attachment";
  readonly id: ItemId;
  readonly name: string;
  readonly mimeType: string;
  readonly uri: string;
  readonly sizeBytes: number | null;
};

export type MessageItem =
  | TextItem
  | ReasoningItem
  | ToolCallItem
  | TerminalItem
  | PlanItem
  | CitationItem
  | SubagentItem
  | NoticeItem
  | AttachmentItem;

export type ItemUpsert =
  | (TextItem & {
      readonly mode: "append" | "replace";
    })
  | (Pick<ReasoningItem, "kind" | "id"> & {
      readonly mode: "append" | "replace";
    } & Partial<Omit<ReasoningItem, "kind" | "id">>)
  | {
      readonly kind: "tool_call";
      readonly id: ItemId;
      readonly title?: string | null;
      readonly toolKind?: string | null;
      readonly status?: ToolCallStatus | null;
      readonly inputDelta?: string;
      readonly inputReplace?: string | null;
      readonly outputDelta?: string;
      readonly outputReplace?: string | null;
      readonly appendContent?: readonly ToolCallContentEntry[];
      readonly replaceContent?: readonly ToolCallContentEntry[] | null;
      readonly locations?: readonly string[] | null;
      readonly cancellable?: boolean;
    }
  | (Pick<TerminalItem, "kind" | "id"> &
      Partial<Pick<TerminalItem, "command" | "exitCode" | "signal" | "cancellable">> & {
        readonly outputDelta?: string;
        readonly outputReplace?: string | null;
      })
  | (Pick<PlanItem, "kind" | "id"> & {
      readonly remove?: boolean;
      readonly format?: PlanItem["format"];
      readonly entries?: readonly PlanStep[];
      readonly content?: string;
      readonly path?: string | null;
    })
  | CitationItem
  | (Pick<SubagentItem, "kind" | "id" | "sessionId"> &
      Partial<Omit<SubagentItem, "kind" | "id" | "sessionId">>)
  | NoticeItem
  | (Omit<AttachmentItem, "sizeBytes"> & Partial<Pick<AttachmentItem, "sizeBytes">>);

export type NodeStatus = "complete" | "streaming" | "cancelled" | "error";

export type RunStopReason = "end_turn" | "cancelled" | "max_tokens" | "refusal";

export type PanelPayload = Readonly<Record<string, unknown>>;

export type TurnIds = {
  readonly userNodeId: NodeId;
  readonly assistantNodeId: NodeId;
  readonly runId: RunId;
};

export type MessageNode = {
  readonly id: NodeId;
  readonly parentId: NodeId | null;
  readonly role: MessageRole;
  readonly status: NodeStatus;
  readonly itemOrder: readonly ItemId[];
  readonly items: Readonly<Record<ItemId, MessageItem>>;
  readonly externalId: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: number;
};

export type RunState =
  | { readonly status: "idle" }
  | ({ readonly status: "running" | "cancelling" } & TurnIds & {
        readonly assistantNode?: MessageNode;
      });

export type QueuedMessage = {
  readonly id: QueueItemId;
  readonly text: string;
  readonly attachments: readonly AttachmentItem[];
  readonly createdAt: number;
};

export type PermissionOption = {
  readonly id: string;
  readonly label: string;
  readonly kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" | "other";
};

export type PendingGate =
  | {
      readonly kind: "permission";
      readonly id: GateId;
      readonly sessionId: string;
      readonly title: string;
      readonly description: string;
      readonly options: readonly PermissionOption[];
      readonly background: boolean;
    }
  | {
      readonly kind: "elicitation";
      readonly id: GateId;
      readonly sessionId: string;
      readonly mode: "form" | "url";
      readonly message: string;
      readonly url: string | null;
      readonly schema: Readonly<Record<string, unknown>> | null;
    };

export type GateResolution =
  | { readonly kind: "permission"; readonly outcome: "selected"; readonly optionId: string }
  | { readonly kind: "permission"; readonly outcome: "cancelled" }
  | {
      readonly kind: "elicitation";
      readonly action: "accept" | "decline" | "cancel";
      readonly content?: Readonly<Record<string, unknown>>;
    };

export type SessionUsage = {
  readonly usedTokens: number | null;
  readonly contextSize: number | null;
  readonly costUsd: number | null;
};

export type RunnableGraph = {
  readonly nodes: Readonly<Record<NodeId, MessageNode>>;
  readonly rootIds: readonly NodeId[];
  readonly activeChildByParent: Readonly<Record<string, NodeId>>;
  readonly run: RunState;
};

export type SideChat = RunnableGraph & {
  readonly id: SideChatId;
  readonly threadId: ThreadId;
  readonly anchorNodeId: NodeId;
  readonly anchorQuote: string | null;
  readonly createdAt: number;
};

export type Thread = RunnableGraph & {
  readonly id: ThreadId;
  readonly title: string;
  readonly adapterId: string;
  readonly modelId: string;
  readonly externalSessionId: string | null;
  readonly queue: readonly QueuedMessage[];
  readonly pendingGates: Readonly<Record<GateId, PendingGate>>;
  readonly pendingGateOrder: readonly GateId[];
  readonly sideChatIds: readonly SideChatId[];
  readonly activeSideChatId: SideChatId | null;
  readonly usage: SessionUsage;
  readonly createdAt: number;
  readonly updatedAt: number;
};

export type RightPanelState = {
  readonly open: boolean;
  readonly activePanelId: PanelId | null;
  readonly payload: PanelPayload | null;
};

export type AppState = {
  readonly threads: Readonly<Record<ThreadId, Thread>>;
  readonly threadOrder: readonly ThreadId[];
  readonly activeThreadId: ThreadId | null;
  readonly sideChats: Readonly<Record<SideChatId, SideChat>>;
  readonly rightPanel: RightPanelState;
  readonly seq: number;
};
