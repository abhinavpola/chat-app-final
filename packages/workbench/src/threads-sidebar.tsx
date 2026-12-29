import { Pressable, ScrollView, Text, View } from "react-native";
import type { ThreadId } from "@chat/core/types";
import { useThreadListController, useThreadSummary } from "@chat/ui/primitives";
import { useTheme } from "@chat/ui/theme-context";
import { threadsSidebarStyles as styles } from "./threads-sidebar.styles.ts";

function ThreadListItem({
  threadId,
  active,
  onSelect,
  onDelete,
}: {
  readonly threadId: ThreadId;
  readonly active: boolean;
  readonly onSelect: (id: ThreadId) => void;
  readonly onDelete: (id: ThreadId) => void;
}) {
  const { tokens } = useTheme();
  const summary = useThreadSummary(threadId);

  if (summary === null) return null;

  return (
    <Pressable
      onPress={() => onSelect(threadId)}
      style={[
        styles.item,
        {
          backgroundColor: active ? tokens.colors.bgSurfaceHover : "transparent",
          borderRadius: tokens.radius.sm,
        },
      ]}
    >
      <View style={styles.itemMain}>
        <View style={styles.itemTitleRow}>
          {summary.running ? (
            <View style={[styles.dot, { backgroundColor: tokens.colors.accent }]} />
          ) : summary.pendingGates > 0 ? (
            <View style={[styles.dot, { backgroundColor: tokens.colors.warning }]} />
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.itemTitle,
              { color: active ? tokens.colors.textPrimary : tokens.colors.textSecondary },
            ]}
          >
            {summary.title}
          </Text>
        </View>
        <Text numberOfLines={1} style={[styles.itemMeta, { color: tokens.colors.textMuted }]}>
          {summary.adapterId}
        </Text>
      </View>

      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          onDelete(threadId);
        }}
        hitSlop={6}
      >
        <Text style={[styles.deleteText, { color: tokens.colors.textMuted }]}>×</Text>
      </Pressable>
    </Pressable>
  );
}

export function ThreadsSidebar({
  onNewThread,
  onOpenSettings,
}: {
  readonly onNewThread: () => void;
  readonly onOpenSettings?: () => void;
}) {
  const { tokens, mode, toggleMode } = useTheme();
  const { threadIds, activeThreadId, selectThread, deleteThread } = useThreadListController();

  return (
    <View
      style={[
        styles.sidebar,
        {
          backgroundColor: tokens.colors.bgSidebar,
          borderRightColor: tokens.colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.brand, { color: tokens.colors.textPrimary }]}>Workbench</Text>
        <Pressable
          onPress={onNewThread}
          style={[
            styles.newBtn,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.sm,
            },
          ]}
        >
          <Text style={[styles.newBtnText, { color: tokens.colors.textPrimary }]}>New chat</Text>
          <Text style={[styles.newBtnText, { color: tokens.colors.textMuted }]}>+</Text>
        </Pressable>
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {threadIds.map((id) => (
          <ThreadListItem
            key={id}
            threadId={id}
            active={id === activeThreadId}
            onSelect={selectThread}
            onDelete={deleteThread}
          />
        ))}
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: tokens.colors.borderSubtle }]}>
        <Pressable onPress={toggleMode} hitSlop={6}>
          <Text style={[styles.footerBtn, { color: tokens.colors.textSecondary }]}>
            {mode === "dark" ? "Light theme" : "Dark theme"}
          </Text>
        </Pressable>
        {onOpenSettings !== undefined ? (
          <Pressable onPress={onOpenSettings} hitSlop={6}>
            <Text style={[styles.footerBtn, { color: tokens.colors.textSecondary }]}>Settings</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
