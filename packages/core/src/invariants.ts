import { getNode, isValidDag } from "./dag.ts";
import type { AppState } from "./types.ts";

export type InvariantViolation = {
  readonly invariant: string;
  readonly detail: string;
};

export function checkAppInvariants(state: AppState): readonly InvariantViolation[] {
  const violations: InvariantViolation[] = [];

  // 1. activeThreadId must be null or reference an existing thread
  if (state.activeThreadId !== null && state.threads[state.activeThreadId] === undefined) {
    violations.push({
      invariant: "activeThreadExists",
      detail: `activeThreadId=${state.activeThreadId} missing from threads`,
    });
  }

  // 2. threadOrder must match keys of threads with no duplicates
  const orderSet = new Set(state.threadOrder);
  if (orderSet.size !== state.threadOrder.length) {
    violations.push({
      invariant: "threadOrderUnique",
      detail: "duplicate thread IDs in threadOrder",
    });
  }
  const threadIds = Object.keys(state.threads);
  if (orderSet.size !== threadIds.length) {
    violations.push({
      invariant: "threadOrderMatchesMap",
      detail: `threadOrder has ${orderSet.size} entries, threads map has ${threadIds.length}`,
    });
  }
  for (const id of state.threadOrder) {
    if (state.threads[id] === undefined) {
      violations.push({
        invariant: "threadOrderReferencesValid",
        detail: `threadOrder references missing thread ${id}`,
      });
    }
  }

  // 3. Per-thread invariants
  for (const threadId of threadIds) {
    const thread = state.threads[threadId];
    if (thread === undefined) {
      continue;
    }

    if (!isValidDag(thread)) {
      violations.push({
        invariant: "threadDagValid",
        detail: `thread ${threadId} has invalid message DAG`,
      });
    }

    // Run state consistency
    if (thread.run.status !== "idle") {
      const userNode = getNode(thread, thread.run.userNodeId);
      const assistantNode = getNode(thread, thread.run.assistantNodeId);
      if (
        thread.run.assistantNode !== undefined &&
        (thread.run.assistantNode.id !== thread.run.assistantNodeId ||
          thread.nodes[thread.run.assistantNodeId] === undefined)
      ) {
        violations.push({
          invariant: "runAssistantNodeValid",
          detail: `thread ${threadId} active run assistantNode mismatch`,
        });
      }
      if (userNode === undefined || userNode.role !== "user") {
        violations.push({
          invariant: "runUserNodeValid",
          detail: `thread ${threadId} active run userNodeId=${thread.run.userNodeId} invalid`,
        });
      }
      if (assistantNode === undefined || assistantNode.role !== "assistant") {
        violations.push({
          invariant: "runAssistantNodeValid",
          detail: `thread ${threadId} active run assistantNodeId=${thread.run.assistantNodeId} invalid`,
        });
      } else if (assistantNode.parentId !== thread.run.userNodeId) {
        violations.push({
          invariant: "runParentLinkValid",
          detail: `thread ${threadId} assistantNode parentId mismatch`,
        });
      }
      if (
        thread.run.status === "running" &&
        assistantNode !== undefined &&
        assistantNode.status !== "streaming"
      ) {
        violations.push({
          invariant: "runningNodeIsStreaming",
          detail: `thread ${threadId} running assistant node has status=${assistantNode.status}`,
        });
      }
      if (
        thread.run.status === "cancelling" &&
        assistantNode !== undefined &&
        assistantNode.status !== "cancelled"
      ) {
        violations.push({
          invariant: "cancellingNodeIsCancelled",
          detail: `thread ${threadId} cancelling assistant node has status=${assistantNode.status}`,
        });
      }
    } else {
      // No node may remain in "streaming" status when the thread run is idle
      for (const nodeId of Object.keys(thread.nodes)) {
        const node = thread.nodes[nodeId];
        if (node !== undefined && node.status === "streaming") {
          violations.push({
            invariant: "idleHasNoStreamingNodes",
            detail: `thread ${threadId} is idle but node ${nodeId} is still streaming`,
          });
        }
      }
    }

    // Item order & items map consistency
    for (const nodeId of Object.keys(thread.nodes)) {
      const node = getNode(thread, nodeId);
      if (node === undefined) {
        continue;
      }
      const itemKeys = Object.keys(node.items);
      if (node.itemOrder.length !== itemKeys.length) {
        violations.push({
          invariant: "nodeItemOrderMatchesMap",
          detail: `thread ${threadId} node ${nodeId} itemOrder/items mismatch`,
        });
      }
      for (const itemId of node.itemOrder) {
        if (node.items[itemId] === undefined) {
          violations.push({
            invariant: "nodeItemOrderValid",
            detail: `thread ${threadId} node ${nodeId} missing item ${itemId}`,
          });
        }
      }
    }

    // Pending gates consistency
    const gateKeys = Object.keys(thread.pendingGates);
    if (gateKeys.length !== thread.pendingGateOrder.length) {
      violations.push({
        invariant: "pendingGatesMatchesOrder",
        detail: `thread ${threadId} pendingGates/order mismatch`,
      });
    }
    for (const gateId of thread.pendingGateOrder) {
      if (thread.pendingGates[gateId] === undefined) {
        violations.push({
          invariant: "pendingGateExists",
          detail: `thread ${threadId} missing pendingGate ${gateId}`,
        });
      }
    }

    // Side chat references
    if (thread.activeSideChatId !== null && !thread.sideChatIds.includes(thread.activeSideChatId)) {
      violations.push({
        invariant: "activeSideChatListed",
        detail: `thread ${threadId} activeSideChatId not in sideChatIds`,
      });
    }
    for (const scId of thread.sideChatIds) {
      const sc = state.sideChats[scId];
      if (sc === undefined) {
        violations.push({
          invariant: "sideChatExists",
          detail: `thread ${threadId} references missing sideChat ${scId}`,
        });
      } else {
        if (sc.threadId !== threadId) {
          violations.push({
            invariant: "sideChatThreadMatches",
            detail: `sideChat ${scId} threadId mismatch`,
          });
        }
        if (thread.nodes[sc.anchorNodeId] === undefined) {
          violations.push({
            invariant: "sideChatAnchorExists",
            detail: `sideChat ${scId} anchorNodeId=${sc.anchorNodeId} missing in thread ${threadId}`,
          });
        }
      }
    }
  }

  // 4. Every sideChat in state.sideChats belongs to an existing thread & has a valid DAG
  for (const scId of Object.keys(state.sideChats)) {
    const sc = state.sideChats[scId];
    if (sc === undefined) {
      continue;
    }
    const parentThread = state.threads[sc.threadId];
    if (parentThread === undefined || !parentThread.sideChatIds.includes(scId)) {
      violations.push({
        invariant: "noOrphanSideChats",
        detail: `sideChat ${scId} has no owning thread ${sc.threadId}`,
      });
    }
    if (!isValidDag(sc)) {
      violations.push({
        invariant: "sideChatDagValid",
        detail: `sideChat ${scId} has invalid DAG`,
      });
    }
    if (sc.run.status === "idle") {
      for (const nodeId of Object.keys(sc.nodes)) {
        const node = sc.nodes[nodeId];
        if (node !== undefined && node.status === "streaming") {
          violations.push({
            invariant: "idleSideChatNoStreaming",
            detail: `sideChat ${scId} is idle but node ${nodeId} is streaming`,
          });
        }
      }
    }
  }

  return violations;
}
