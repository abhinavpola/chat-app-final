import { useState } from "react";
import { getNode, getSiblingInfo, type SiblingInfo } from "@chat/core/dag";
import { createId as nextId } from "@chat/core/primitives";
import type { NodeId, ThreadId } from "@chat/core/types";
import { shallowEqual, useChatStore, useStoreSelector } from "./store-hooks.tsx";

function siblingsEqual(a: SiblingInfo | null, b: SiblingInfo | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.index === b.index &&
      a.total === b.total &&
      shallowEqual(a.siblingIds, b.siblingIds))
  );
}

export function useMessageController(threadId: ThreadId, nodeId: NodeId) {
  const store = useChatStore();
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState("");
  const [copied, setCopied] = useState(false);

  const node = useStoreSelector((s) => {
    const t = s.threads[threadId];
    return t !== undefined ? getNode(t, nodeId) : undefined;
  });
  const siblings = useStoreSelector((s) => {
    const t = s.threads[threadId];
    return t !== undefined ? getSiblingInfo(t, nodeId) : null;
  }, siblingsEqual);

  const plainText =
    node === undefined
      ? ""
      : node.itemOrder
          .map((id) => node.items[id])
          .filter((i): i is Extract<typeof i, { kind: "text" }> => i?.kind === "text")
          .map((i) => i.text)
          .join("\n");

  const startEdit = () => {
    setEditDraft(plainText);
    setEditing(true);
  };

  const cancelEdit = () => setEditing(false);

  const commitEditAndFork = () => {
    if (node === undefined) return;
    const trimmed = editDraft.trim();
    if (trimmed.length === 0) return;
    setEditing(false);
    store.dispatch({
      type: "MESSAGE_EDIT_AND_FORK",
      threadId,
      targetNodeId: node.id,
      newText: trimmed,
      newUserNodeId: nextId("u"),
      assistantNodeId: nextId("a"),
      runId: nextId("r"),
      now: Date.now(),
    });
  };

  const replay = () => {
    if (node === undefined) return;
    store.dispatch({
      type: "MESSAGE_REPLAY",
      threadId,
      targetNodeId: node.id,
      assistantNodeId: nextId("a"),
      runId: nextId("r"),
      now: Date.now(),
    });
  };

  const openSideChat = () => {
    if (node === undefined) return;
    store.dispatch({
      type: "SIDE_CHAT_OPEN",
      threadId,
      sideChatId: nextId("sc"),
      anchorNodeId: node.id,
      anchorQuote: plainText.slice(0, 140) || null,
      now: Date.now(),
    });
  };

  const copy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(plainText).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const switchBranch = (delta: -1 | 1) => {
    if (node === undefined || siblings === null) return;
    const targetId = siblings.siblingIds[siblings.index + delta];
    if (targetId === undefined) return;
    store.dispatch({
      type: "BRANCH_SWITCH",
      threadId,
      parentId: node.parentId,
      childId: targetId,
    });
  };

  return {
    node,
    siblings,
    isUser: node?.role === "user",
    isStreaming: node?.status === "streaming",
    plainText,
    copied,
    editing,
    editDraft,
    setEditDraft,
    startEdit,
    cancelEdit,
    commitEditAndFork,
    replay,
    openSideChat,
    copy,
    switchBranch,
  };
}
