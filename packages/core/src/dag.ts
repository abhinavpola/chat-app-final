import { ROOT_PARENT_KEY, type MessageNode, type NodeId, type RunnableGraph } from "./types.ts";

export type DagContainer = Omit<RunnableGraph, "run"> & {
  readonly run?: RunnableGraph["run"];
};

export function getNode(container: DagContainer, nodeId: NodeId): MessageNode | undefined {
  const run = container.run;
  if (
    run !== undefined &&
    run.status !== "idle" &&
    run.assistantNode !== undefined &&
    run.assistantNodeId === nodeId
  ) {
    return run.assistantNode;
  }
  return container.nodes[nodeId];
}

export function parentKey(parentId: NodeId | null): string {
  return parentId === null ? ROOT_PARENT_KEY : parentId;
}

// Rows and turn pairs share one ordered index per immutable topology, never persisted.
const childrenByNodes = new WeakMap<DagContainer["nodes"], Map<NodeId, NodeId[]>>();

export function getChildrenOf(container: DagContainer, parentId: NodeId | null): readonly NodeId[] {
  if (parentId === null) {
    return container.rootIds;
  }
  const { nodes } = container;
  let index = childrenByNodes.get(nodes);
  if (index === undefined) {
    index = new Map();
    for (const id of Object.keys(nodes)) {
      const parent = nodes[id]?.parentId;
      if (parent === null || parent === undefined) continue;
      const children = index.get(parent);
      if (children === undefined) index.set(parent, [id]);
      else children.push(id);
    }
    childrenByNodes.set(nodes, index);
  }
  return index.get(parentId) ?? [];
}

const paths = new WeakMap<
  DagContainer["nodes"],
  WeakMap<DagContainer["activeChildByParent"], readonly NodeId[]>
>();

export function getActiveNodeIds(container: DagContainer): readonly NodeId[] {
  const base = container.nodes;
  let byBranch = paths.get(base);
  if (!byBranch) {
    byBranch = new WeakMap();
    paths.set(base, byBranch);
  }
  const cached = byBranch.get(container.activeChildByParent);
  if (cached) return cached;
  const path: NodeId[] = [];
  const visited = new Set<NodeId>();
  let currentParent: NodeId | null = null;

  while (true) {
    const key = parentKey(currentParent);
    const chosenId = container.activeChildByParent[key];
    if (chosenId === undefined) {
      break;
    }
    if (visited.has(chosenId)) {
      break;
    }
    const node = base[chosenId];
    if (node === undefined) {
      break;
    }
    visited.add(chosenId);
    path.push(node.id);
    currentParent = chosenId;
  }

  byBranch.set(container.activeChildByParent, path);
  return path;
}

export function getActivePath(container: DagContainer): readonly MessageNode[] {
  return getActiveNodeIds(container).map((id) => getNode(container, id)!);
}

export function getActiveTipId(container: DagContainer): NodeId | null {
  return getActiveNodeIds(container).at(-1) ?? null;
}

export type SiblingInfo = {
  readonly index: number;
  readonly total: number;
  readonly siblingIds: readonly NodeId[];
};

export function getSiblingInfo(container: DagContainer, nodeId: NodeId): SiblingInfo | null {
  const node = container.nodes[nodeId];
  if (node === undefined) {
    return null;
  }
  const siblingIds = getChildrenOf(container, node.parentId);
  const index = siblingIds.indexOf(nodeId);
  if (index === -1) {
    return null;
  }
  return {
    index,
    total: siblingIds.length,
    siblingIds,
  };
}

export function getPathToNode(
  container: DagContainer,
  targetNodeId: NodeId,
): readonly MessageNode[] {
  const reversed: MessageNode[] = [];
  const visited: Record<NodeId, boolean> = {};
  let cursor: NodeId | null = targetNodeId;

  while (cursor !== null) {
    if (visited[cursor] === true) {
      break;
    }
    const node: MessageNode | undefined = getNode(container, cursor);
    if (node === undefined) {
      break;
    }
    visited[cursor] = true;
    reversed.push(node);
    cursor = node.parentId;
  }

  reversed.reverse();
  return reversed;
}

export function isValidDag(container: DagContainer): boolean {
  const { nodes } = container;
  const roots = new Set(container.rootIds);

  // Every rootId must exist and have parentId === null
  for (const rootId of roots) {
    const node = nodes[rootId];
    if (node === undefined || node.parentId !== null) {
      return false;
    }
  }

  // A previous walk already proved its entire chain reaches a root. Only a
  // second visit in the current walk is a cycle, including in detached branches.
  const visitedFrom = new Map<NodeId, NodeId>();
  for (const id of Object.keys(nodes)) {
    let cur: NodeId | null = id;
    while (cur !== null) {
      const start = visitedFrom.get(cur);
      if (start === id) return false;
      if (start !== undefined) break;
      const node: MessageNode | undefined = nodes[cur];
      if (node === undefined || node.id !== cur) return false;
      if (node.parentId === null && !roots.has(cur)) return false;
      visitedFrom.set(cur, id);
      cur = node.parentId;
    }
  }

  // Every activeChildByParent entry must point to a valid child of that parent
  for (const key of Object.keys(container.activeChildByParent)) {
    const childId = container.activeChildByParent[key];
    if (childId === undefined) {
      return false;
    }
    const child = container.nodes[childId];
    if (child === undefined) {
      return false;
    }
    const expectedParent = key === ROOT_PARENT_KEY ? null : key;
    if (child.parentId !== expectedParent) {
      return false;
    }
    if (expectedParent !== null && container.nodes[expectedParent] === undefined) {
      return false;
    }
  }

  return true;
}
