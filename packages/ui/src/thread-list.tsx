import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useRef, useState, type Ref } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { ThreadId } from "@chat/core/types";
import { MessageRow } from "./message-row.tsx";
import { useThreadViewport } from "./primitives.ts";
import { useTheme } from "./theme-context.tsx";
import { threadListStyles as styles } from "./thread-list.styles.ts";

const STARTER_SUGGESTIONS = [
  {
    title: "Inspect an ACP v2 diff",
    desc: "Stream a plan + git_patch and open the Diffs panel",
    prompt: "show me a diff",
  },
  {
    title: "Test permission & queue barrier",
    desc: "Pause on an approval card while queuing follow-ups",
    prompt: "test permission gate",
  },
  {
    title: "Stress-test scroll stability",
    desc: "High-speed streaming markdown without scroll-fight",
    prompt: "stress test streaming",
  },
  {
    title: "Simulate reasoning & tools",
    desc: "Hit the local Bun.serve LLM simulator with citations",
    prompt: "/sim preset=tools ttft=20 tps=90",
  },
] as const;

export type ThreadListHandle = Pick<LegendListRef, "scrollToIndex" | "scrollToEnd" | "getState">;

type SavedScrollPosition = {
  readonly offset: number;
  readonly followingEnd: boolean;
};

const threadScrollMemory = new Map<ThreadId, SavedScrollPosition>();

export function ThreadList({
  threadId,
  ref,
  onReady,
}: {
  readonly threadId: ThreadId;
  readonly ref?: Ref<ThreadListHandle>;
  readonly onReady?: () => void;
}) {
  const { tokens } = useTheme();
  const { nodeIds, isEmpty, submitPrompt } = useThreadViewport(threadId);
  const list = useRef<LegendListRef | null>(null);
  const [showJump, setShowJump] = useState(false);

  const handleReady = () => {
    const saved = threadScrollMemory.get(threadId);
    if (saved !== undefined && !saved.followingEnd) {
      list.current?.scrollToOffset({ offset: saved.offset, animated: false });
      setShowJump(true);
    } else {
      setShowJump(false);
    }
    onReady?.();
  };

  if (isEmpty)
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.empty}>
          <Text style={[styles.emptyTitle, { color: tokens.colors.textPrimary }]}>
            How can I help you today?
          </Text>
          <Text style={[styles.emptySubtitle, { color: tokens.colors.textMuted }]}>
            Cross-platform assistant workbench with branching, queued follow-ups, ACP v2 diffs, and
            pluggable side panels.
          </Text>
          <View style={styles.suggestionsGrid}>
            {STARTER_SUGGESTIONS.map((item) => (
              <Pressable
                key={item.title}
                onPress={() => submitPrompt(item.prompt)}
                style={({ pressed }) => [
                  styles.suggestionCard,
                  {
                    backgroundColor: pressed
                      ? tokens.colors.bgSurfaceHover
                      : tokens.colors.bgSurface,
                    borderColor: pressed ? tokens.colors.borderStrong : tokens.colors.borderSubtle,
                    opacity: pressed ? 0.92 : 1,
                  },
                ]}
              >
                <Text style={[styles.suggestionTitle, { color: tokens.colors.textPrimary }]}>
                  {item.title}
                </Text>
                <Text style={[styles.suggestionDesc, { color: tokens.colors.textMuted }]}>
                  {item.desc}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>
    );

  return (
    <View style={styles.container}>
      <LegendList
        ref={(instance) => {
          list.current = instance;
          if (typeof ref === "function") return ref(instance);
          if (ref) ref.current = instance;
        }}
        data={nodeIds}
        dataKey={threadId}
        keyExtractor={(id) => id}
        renderItem={({ item }) => <MessageRow threadId={threadId} nodeId={item} />}
        style={styles.scroll}
        contentContainerStyle={styles.messages}
        estimatedItemSize={120}
        initialScrollAtEnd
        maintainScrollAtEnd={{ animated: false }}
        maintainScrollAtEndThreshold={0.05}
        keyboardDismissMode="interactive"
        onReady={handleReady}
        onScroll={() => {
          const state = list.current?.getState();
          if (state) {
            const away = !state.isFollowingEnd && state.distanceFromEnd > 36;
            threadScrollMemory.set(threadId, {
              offset: state.scroll,
              followingEnd: !away,
            });
            setShowJump(away);
          }
        }}
      />
      {showJump ? (
        <Pressable
          onPress={() => {
            threadScrollMemory.set(threadId, { offset: 0, followingEnd: true });
            setShowJump(false);
            void list.current?.scrollToEnd({ animated: true });
          }}
          style={({ pressed }) => [
            styles.jumpPill,
            {
              backgroundColor: pressed ? tokens.colors.bgSurfaceHover : tokens.colors.bgElevated,
              borderColor: tokens.colors.borderStrong,
              borderRadius: tokens.radius.pill,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Text style={[styles.jumpText, { color: tokens.colors.textPrimary }]}>
            ↓ Jump to latest
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
