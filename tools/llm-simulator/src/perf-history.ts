import { createInitialState, reduce } from "@chat/core/reducer";
import { ROOT_PARENT_KEY, type AppState, type MessageNode, type Thread } from "@chat/core/types";

function makeNode(
  id: string,
  parentId: string | null,
  role: MessageNode["role"],
  timestamp: number,
  text: string,
): MessageNode {
  const itemId = `${id}_text`;
  return {
    id,
    parentId,
    role,
    status: "complete",
    createdAt: timestamp,
    itemOrder: [itemId],
    items: { [itemId]: { kind: "text", id: itemId, text } },
    externalId: null,
    errorMessage: null,
  };
}

// Build the fixture in one pass outside timed regions, not via 5,000 immutable appends.
export function makeHistory(turns: number, count = 1): AppState {
  const threads: Record<string, Thread> = {};
  for (let i = 0; i < count; i++) {
    const id = `t${i}`;
    const base = reduce(createInitialState(), {
      type: "THREAD_CREATE",
      threadId: id,
      title: "History",
      adapterId: "perf",
      modelId: "perf",
      now: 0,
    }).state.threads[id]!;
    const nodes: Record<string, MessageNode> = {};
    const edges: Record<string, string> = {};
    let parent: string | null = null;
    for (let j = 0; j < turns; j++) {
      const user = `u${j}`;
      const answer = `a${j}`;
      nodes[user] = makeNode(user, parent, "user", j, `Request ${j}`);
      nodes[answer] = makeNode(
        answer,
        user,
        "assistant",
        j,
        `Reply ${j}: **completed** with \`exit 0\`.` +
          (j % 5 ? "" : "\n\n- Compile\n- Run tests\n- Review changes"),
      );
      edges[parent ?? ROOT_PARENT_KEY] = user;
      edges[user] = answer;
      parent = answer;
    }
    threads[id] = {
      ...base,
      nodes,
      rootIds: ["u0"],
      activeChildByParent: edges,
    };
  }
  return {
    ...createInitialState(),
    threads,
    threadOrder: Object.keys(threads),
    activeThreadId: "t0",
  };
}
