import { getActiveNodeIds, getNode } from "@chat/core/dag";
import type {
  CitationItem,
  DiffChangeItem,
  MessageItem,
  MessageNode,
  NodeId,
  PlanItem,
  ReasoningItem,
  SubagentItem,
  TerminalItem,
  Thread,
  ToolCallItem,
} from "@chat/core/types";

export type CollectedDiff = {
  readonly key: string;
  readonly toolCallId: ToolCallItem["id"];
  readonly toolTitle: ToolCallItem["title"];
  readonly diff: DiffChangeItem;
};

export type CollectedArtifacts = {
  readonly terminals: readonly TerminalItem[];
  readonly plans: readonly PlanItem[];
  readonly subagents: readonly SubagentItem[];
  readonly citations: readonly CitationItem[];
  readonly toolCalls: readonly ToolCallItem[];
  readonly reasoning: readonly ReasoningItem[];
};

type Result = CollectedArtifacts & { readonly diffs: readonly CollectedDiff[] };
type Builder = { -readonly [K in keyof Result]: Result[K][number][] };
const empty: Result = {
  terminals: [],
  plans: [],
  subagents: [],
  citations: [],
  toolCalls: [],
  reasoning: [],
  diffs: [],
};

function copy(from: Result): Builder {
  return {
    terminals: [...from.terminals],
    plans: [...from.plans],
    subagents: [...from.subagents],
    citations: [...from.citations],
    toolCalls: [...from.toolCalls],
    reasoning: [...from.reasoning],
    diffs: [...from.diffs],
  };
}

function collect(out: Builder, nodeId: NodeId, item: MessageItem) {
  switch (item.kind) {
    case "terminal":
      out.terminals.push(item);
      break;
    case "plan":
      out.plans.push(item);
      break;
    case "subagent":
      out.subagents.push(item);
      break;
    case "citation":
      out.citations.push(item);
      break;
    case "reasoning":
      out.reasoning.push(item);
      break;
    case "tool_call":
      out.toolCalls.push(item);
      item.content.forEach((entry, idx) => {
        if (entry.type === "diff")
          out.diffs.push({
            key: `${nodeId}:${item.id}:${idx}`,
            toolCallId: item.id,
            toolTitle: item.title,
            diff: entry.diff,
          });
      });
      break;
    case "text":
    case "notice":
    case "attachment":
      break;
    default: {
      item satisfies never;
    }
  }
}

// Active IDs are shared only by content updates in the same run and branch.
// Keep the settled prefix separate: removed plans and replaced diffs must disappear.
const cache = new WeakMap<
  readonly NodeId[],
  {
    prefix: Result;
    last: MessageNode | undefined;
    items: MessageItem[];
    result: Result;
  }
>();

export function selectArtifacts(thread: Thread | undefined): Result {
  if (!thread) return empty;
  const path = getActiveNodeIds(thread);
  // Imported histories can have an in-flight assistant above the visible tip.
  const ids =
    thread.run.status !== "idle" && thread.run.assistantNodeId !== path.at(-1)
      ? path.slice()
      : path;
  const tail = ids.at(-1);
  if (tail === undefined) return empty;
  const last = getNode(thread, tail)!;
  let entry = cache.get(ids);
  if (!entry) {
    const prefix = copy(empty);
    for (let i = 0; i < ids.length - 1; i++) {
      const node = getNode(thread, ids[i]!)!;
      for (const key of node.itemOrder) collect(prefix, node.id, node.items[key]!);
    }
    entry = { prefix, last: undefined, items: [], result: prefix };
    cache.set(ids, entry);
  }
  if (entry.last === last) return entry.result;
  const items = last.itemOrder
    .map((key) => last.items[key]!)
    .filter((item) => item.kind !== "text");
  entry.last = last;
  if (items.length === entry.items.length && items.every((x, i) => entry.items[i] === x))
    return entry.result;
  const result = copy(entry.prefix);
  for (const item of items) collect(result, tail, item);
  entry.items = items;
  entry.result = result;
  return result;
}
