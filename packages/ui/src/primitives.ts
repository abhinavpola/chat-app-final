import { useRef, useState, type ComponentRef } from "react";
import {
  Platform,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
  type TextInputProps,
} from "react-native";
import { getActiveNodeIds } from "@chat/core/dag";
import { createId as nextId } from "@chat/core/primitives";
import type { ThreadId } from "@chat/core/types";
import { shallowEqual, useChatStore, useStoreSelector } from "@chat/react/store-hooks";
import type { AdapterOption } from "@chat/react/thread-hooks";

export {
  renderDiffPatchLines,
  useDiffsController,
  type CollectedDiff,
} from "@chat/react/diff-hooks";
export { useMessageController } from "@chat/react/message-hooks";
export {
  useBackgroundRunsSummary,
  useRightPanelController,
  useThreadListController,
  useThreadSummary,
  type AdapterOption,
  type ThreadGroup,
  type ThreadTimeBucket,
} from "@chat/react/thread-hooks";

const BOTTOM_STICK_THRESHOLD_PX = 36;

export function useThreadViewport(threadId: ThreadId) {
  const store = useChatStore();
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const pinnedRef = useRef(true);
  const lastScrollYRef = useRef(0);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);

  const nodeIds = useStoreSelector((s) => {
    const t = s.threads[threadId];
    return t !== undefined ? getActiveNodeIds(t) : [];
  }, shallowEqual);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    const isNearBottom = distanceFromBottom <= BOTTOM_STICK_THRESHOLD_PX;
    const scrolledUp = contentOffset.y < lastScrollYRef.current - 2;
    lastScrollYRef.current = contentOffset.y;

    if (isNearBottom) {
      pinnedRef.current = true;
      if (showJumpToBottom) setShowJumpToBottom(false);
    } else if (scrolledUp) {
      pinnedRef.current = false;
      if (!showJumpToBottom) setShowJumpToBottom(true);
    }
  };

  const onContentSizeChange = () => {
    if (pinnedRef.current) {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  };

  const jumpToBottom = () => {
    pinnedRef.current = true;
    setShowJumpToBottom(false);
    scrollRef.current?.scrollToEnd({ animated: true });
  };

  const submitPrompt = (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId,
      text: trimmed,
      userNodeId: nextId("u"),
      assistantNodeId: nextId("a"),
      runId: nextId("r"),
      queueItemId: nextId("q"),
      now: Date.now(),
    });
  };

  return {
    scrollRef,
    nodeIds,
    isEmpty: nodeIds.length === 0,
    showJumpToBottom,
    jumpToBottom,
    submitPrompt,
    scrollProps: {
      onScroll,
      scrollEventThrottle: 16,
      onContentSizeChange,
      keyboardDismissMode: "interactive" as const,
      webAnchorStyle: Platform.OS === "web" ? ({ overflowAnchor: "none" } as object) : null,
    },
  };
}

export function useComposerController(threadId: ThreadId, adapters: readonly AdapterOption[] = []) {
  const store = useChatStore();
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null);
  const [queueDraft, setQueueDraft] = useState("");

  const runStatus = useStoreSelector((s) => s.threads[threadId]?.run.status ?? "idle");
  const queue = useStoreSelector((s) => s.threads[threadId]?.queue);
  const activeAdapterId = useStoreSelector((s) => s.threads[threadId]?.adapterId ?? "");
  const activeAdapter = adapters.find((a) => a.id === activeAdapterId) ?? adapters[0];

  const isRunning = runStatus === "running" || runStatus === "cancelling";
  const canSend = draft.trim().length > 0;

  const submitText = (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId,
      text: trimmed,
      userNodeId: nextId("u"),
      assistantNodeId: nextId("a"),
      runId: nextId("r"),
      queueItemId: nextId("q"),
      now: Date.now(),
    });
  };

  const submit = () => {
    if (draft.trim().length === 0) return;
    const text = draft;
    setDraft("");
    submitText(text);
  };

  const stop = () => store.dispatch({ type: "RUN_STOP", threadId, now: Date.now() });

  const setAdapter = (adapter: AdapterOption) =>
    store.dispatch({
      type: "THREAD_SET_MODEL",
      threadId,
      adapterId: adapter.id,
      modelId: adapter.defaultModelId,
    });

  const startQueueEdit = (queueItemId: string, text: string) => {
    setEditingQueueId(queueItemId);
    setQueueDraft(text);
  };

  const commitQueueEdit = (queueItemId: string) => {
    const trimmed = queueDraft.trim();
    if (trimmed.length > 0) {
      store.dispatch({ type: "QUEUE_EDIT", threadId, queueItemId, text: trimmed });
    }
    setEditingQueueId(null);
    setQueueDraft("");
  };

  const removeQueueItem = (queueItemId: string) =>
    store.dispatch({ type: "QUEUE_REMOVE", threadId, queueItemId });

  const inputProps: Pick<
    TextInputProps,
    "value" | "onChangeText" | "onFocus" | "onBlur" | "multiline" | "onKeyPress"
  > = {
    value: draft,
    onChangeText: setDraft,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    multiline: true,
    onKeyPress: (e) => {
      if (Platform.OS === "web") {
        const nativeEv = e.nativeEvent as unknown as {
          key?: string;
          shiftKey?: boolean;
          preventDefault?: () => void;
        };
        if (nativeEv.key === "Enter" && !nativeEv.shiftKey) {
          e.preventDefault?.();
          nativeEv.preventDefault?.();
          submit();
        }
      }
    },
  };

  const webInputReset =
    Platform.OS === "web" ? ({ outlineStyle: "none" } as unknown as object) : undefined;

  return {
    draft,
    setDraft,
    focused,
    isRunning,
    canSend,
    queue: queue ?? [],
    activeAdapter,
    editingQueueId,
    queueDraft,
    setQueueDraft,
    submit,
    submitText,
    stop,
    setAdapter,
    startQueueEdit,
    commitQueueEdit,
    removeQueueItem,
    inputProps,
    webInputReset,
  };
}
