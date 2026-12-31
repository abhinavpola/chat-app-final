import { FlatList, Platform, Pressable, Text, TextInput, View } from "react-native";
import type { ThreadId } from "@chat/core/types";
import { useThreadListController, useThreadSummary } from "@chat/ui/primitives";
import { useTheme } from "@chat/ui/theme-context";
import { threadsSidebarStyles as styles } from "./threads-sidebar.styles.ts";

const webInputReset =
  Platform.OS === "web" ? ({ outlineStyle: "none" } as unknown as object) : undefined;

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
      style={({ pressed }) => [
        styles.item,
        {
          backgroundColor: active || pressed ? tokens.colors.bgSurfaceHover : "transparent",
          borderRadius: tokens.radius.sm,
          opacity: pressed ? 0.85 : 1,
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
        accessibilityLabel="Delete thread"
        onPress={(e) => {
          e.stopPropagation();
          onDelete(threadId);
        }}
        hitSlop={6}
        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
      >
        <Text style={[styles.deleteText, { color: tokens.colors.textMuted }]}>×</Text>
      </Pressable>
    </Pressable>
  );
}

export function ThreadsSidebar({
  onNewThread,
  onDeleteThread,
  onOpenSettings,
}: {
  readonly onNewThread: () => void;
  readonly onDeleteThread?: (id: ThreadId) => void;
  readonly onOpenSettings?: () => void;
}) {
  const { tokens, mode, toggleMode } = useTheme();
  const { threadIds, activeThreadId, searchQuery, setSearchQuery, selectThread, deleteThread } =
    useThreadListController();

  const handleDelete = onDeleteThread ?? deleteThread;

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
          style={({ pressed }) => [
            styles.newBtn,
            {
              backgroundColor: pressed ? tokens.colors.bgSurfaceHover : tokens.colors.bgSurface,
              borderColor: pressed ? tokens.colors.borderStrong : tokens.colors.borderSubtle,
              borderRadius: tokens.radius.sm,
              opacity: pressed ? 0.88 : 1,
            },
          ]}
        >
          <Text style={[styles.newBtnText, { color: tokens.colors.textPrimary }]}>New chat</Text>
          <Text style={[styles.newBtnText, { color: tokens.colors.textMuted }]}>+</Text>
        </Pressable>

        <View
          style={[
            styles.searchWrap,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.sm,
            },
          ]}
        >
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search threads…"
            placeholderTextColor={tokens.colors.textMuted}
            style={[styles.searchInput, { color: tokens.colors.textPrimary }, webInputReset]}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              accessibilityLabel="Clear search"
              onPress={() => setSearchQuery("")}
              hitSlop={6}
              style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
            >
              <Text style={[styles.clearText, { color: tokens.colors.textMuted }]}>×</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <FlatList
        data={threadIds}
        keyExtractor={(id) => id}
        renderItem={({ item }) => (
          <ThreadListItem
            threadId={item}
            active={item === activeThreadId}
            onSelect={selectThread}
            onDelete={handleDelete}
          />
        )}
        ListEmptyComponent={
          searchQuery.trim().length > 0 ? (
            <Text style={[styles.emptySearch, { color: tokens.colors.textMuted }]}>
              No matching threads
            </Text>
          ) : undefined
        }
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={24}
        windowSize={7}
      />

      <View style={[styles.footer, { borderTopColor: tokens.colors.borderSubtle }]}>
        <Pressable
          onPress={toggleMode}
          hitSlop={6}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <Text style={[styles.footerBtn, { color: tokens.colors.textSecondary }]}>
            {mode === "dark" ? "Light theme" : "Dark theme"}
          </Text>
        </Pressable>
        {onOpenSettings !== undefined ? (
          <Pressable
            onPress={onOpenSettings}
            hitSlop={6}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <Text style={[styles.footerBtn, { color: tokens.colors.textSecondary }]}>Settings</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
