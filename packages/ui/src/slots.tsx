import { useState, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import type { SiblingInfo } from "@chat/core/dag";
import type { NodeId, QueuedMessage, QueueItemId, ThreadId } from "@chat/core/types";
import {
  type AdapterOption,
  type ThreadGroup,
  useDiffsController,
  useThreadSummary,
  type useThreadViewport,
} from "./primitives.ts";
import { slotStyles as s } from "./slots.styles.ts";
import { useTheme } from "./theme-context.tsx";

export function BranchPicker({
  siblings,
  onSwitch,
  textStyle,
}: {
  readonly siblings: SiblingInfo | null;
  readonly onSwitch: (delta: -1 | 1) => void;
  readonly textStyle?: StyleProp<TextStyle>;
}) {
  const { tokens } = useTheme();
  if (siblings === null || siblings.total <= 1) return null;
  return (
    <View style={s.rowGap5}>
      <Pressable onPress={() => onSwitch(-1)} disabled={siblings.index === 0} hitSlop={6}>
        <Text style={[s.smallAction, { color: tokens.colors.textMuted }, textStyle]}>‹</Text>
      </Pressable>
      <Text style={[s.smallAction, { color: tokens.colors.textMuted }, textStyle]}>
        {siblings.index + 1}/{siblings.total}
      </Text>
      <Pressable
        onPress={() => onSwitch(1)}
        disabled={siblings.index >= siblings.total - 1}
        hitSlop={6}
      >
        <Text style={[s.smallAction, { color: tokens.colors.textMuted }, textStyle]}>›</Text>
      </Pressable>
    </View>
  );
}

export function MessageEditBox({
  draft,
  onChange,
  onCancel,
  onSubmit,
  submitLabel = "Save & Submit",
}: {
  readonly draft: string;
  readonly onChange: (text: string) => void;
  readonly onCancel: () => void;
  readonly onSubmit: () => void;
  readonly submitLabel?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        s.editBox,
        { backgroundColor: tokens.colors.bgSurface, borderColor: tokens.colors.borderStrong },
      ]}
    >
      <TextInput
        value={draft}
        onChangeText={onChange}
        multiline
        autoFocus
        style={[s.editInput, { color: tokens.colors.textPrimary }]}
      />
      <View style={s.editActions}>
        <Pressable onPress={onCancel} style={s.pillBtn}>
          <Text style={[s.smallAction, { color: tokens.colors.textSecondary }]}>Cancel</Text>
        </Pressable>
        <Pressable
          onPress={onSubmit}
          style={[s.pillBtn, { backgroundColor: tokens.colors.accent }]}
        >
          <Text style={[s.smallAction, { color: tokens.colors.accentFg }]}>{submitLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function QueuePreview({
  queue,
  onRemove,
  style,
}: {
  readonly queue: readonly QueuedMessage[];
  readonly onRemove: (id: QueueItemId) => void;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  if (queue.length === 0) return null;
  return (
    <View
      style={[
        s.queueBar,
        { backgroundColor: tokens.colors.bgSurface, borderColor: tokens.colors.borderSubtle },
        style,
      ]}
    >
      <Text style={[s.queueTitle, { color: tokens.colors.textMuted }]}>
        QUEUED ({queue.length})
      </Text>
      {queue.map((item) => (
        <View key={item.id} style={s.queueRow}>
          <Text numberOfLines={1} style={[s.queueText, { color: tokens.colors.textSecondary }]}>
            {item.text}
          </Text>
          <Pressable onPress={() => onRemove(item.id)} hitSlop={6}>
            <Text style={{ color: tokens.colors.danger, fontSize: 13 }}>×</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

export function ModelSelect({
  models,
  active,
  onSelect,
  placement = "below",
  triggerStyle,
  labelStyle,
}: {
  readonly models: readonly AdapterOption[];
  readonly active: AdapterOption;
  readonly onSelect: (model: AdapterOption) => void;
  readonly placement?: "above" | "below";
  readonly triggerStyle?: StyleProp<ViewStyle>;
  readonly labelStyle?: StyleProp<TextStyle>;
}) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <View style={s.modelWrap}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        style={[
          s.modelTrigger,
          { backgroundColor: open ? tokens.colors.bgSurfaceHover : "transparent" },
          triggerStyle,
        ]}
      >
        <Text style={[s.modelLabel, { color: tokens.colors.textPrimary }, labelStyle]}>
          {active.name}
        </Text>
        <Text style={{ color: tokens.colors.textMuted, fontSize: 11 }}>▾</Text>
      </Pressable>
      {open ? (
        <View
          style={[
            s.modelMenu,
            placement === "above" ? s.menuAbove : s.menuBelow,
            { backgroundColor: tokens.colors.bgElevated, borderColor: tokens.colors.borderStrong },
          ]}
        >
          {models.map((m) => (
            <Pressable
              key={m.id}
              onPress={() => {
                onSelect(m);
                setOpen(false);
              }}
              style={[
                s.modelOption,
                { backgroundColor: m.id === active.id ? tokens.colors.accentMuted : "transparent" },
              ]}
            >
              <Text style={[s.modelOptTitle, { color: tokens.colors.textPrimary }]}>{m.name}</Text>
              <Text style={[s.modelOptSub, { color: tokens.colors.textMuted }]}>
                {m.defaultModelId}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

type GroupedThreadRowProps = {
  readonly threadId: ThreadId;
  readonly active: boolean;
  readonly onSelect: (id: ThreadId) => void;
  readonly onDelete: (id: ThreadId) => void;
  readonly activeBg?: string;
};

function GroupedThreadRow({
  threadId,
  active,
  onSelect,
  onDelete,
  activeBg,
}: GroupedThreadRowProps) {
  const { tokens } = useTheme();
  const summary = useThreadSummary(threadId);
  if (summary === null) return null;
  return (
    <Pressable
      onPress={() => onSelect(threadId)}
      style={[
        s.threadRow,
        { backgroundColor: active ? (activeBg ?? tokens.colors.bgSurface) : "transparent" },
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          s.threadTitle,
          { color: active ? tokens.colors.textPrimary : tokens.colors.textSecondary },
        ]}
      >
        {summary.title}
      </Text>
      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          onDelete(threadId);
        }}
        hitSlop={6}
      >
        <Text style={[s.threadDel, { color: tokens.colors.textMuted }]}>×</Text>
      </Pressable>
    </Pressable>
  );
}

export function GroupedThreadList({
  groups,
  activeThreadId,
  onSelect,
  onDelete,
  activeBg,
  bucketStyle,
}: Pick<GroupedThreadRowProps, "onSelect" | "onDelete" | "activeBg"> & {
  readonly groups: readonly ThreadGroup[];
  readonly activeThreadId: ThreadId | null;
  readonly bucketStyle?: StyleProp<TextStyle>;
}) {
  const { tokens } = useTheme();
  return (
    <ScrollView style={s.flex1}>
      {groups.map((group) => (
        <View key={group.label}>
          <Text style={[s.bucketLabel, { color: tokens.colors.textMuted }, bucketStyle]}>
            {group.label}
          </Text>
          {group.threadIds.map((id) => (
            <GroupedThreadRow
              key={id}
              threadId={id}
              active={id === activeThreadId}
              onSelect={onSelect}
              onDelete={onDelete}
              activeBg={activeBg}
            />
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

export function ThreadViewport({
  viewport,
  contentStyle,
  renderMessage,
}: {
  readonly viewport: ReturnType<typeof useThreadViewport>;
  readonly contentStyle?: StyleProp<ViewStyle>;
  readonly renderMessage: (nodeId: NodeId) => ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={s.viewportWrap}>
      <ScrollView
        ref={viewport.scrollRef}
        style={[s.flex1, viewport.scrollProps.webAnchorStyle]}
        contentContainerStyle={contentStyle}
        onScroll={viewport.scrollProps.onScroll}
        scrollEventThrottle={viewport.scrollProps.scrollEventThrottle}
        onContentSizeChange={viewport.scrollProps.onContentSizeChange}
        keyboardDismissMode={viewport.scrollProps.keyboardDismissMode}
      >
        {viewport.nodeIds.map((id) => renderMessage(id))}
      </ScrollView>
      {viewport.showJumpToBottom ? (
        <Pressable
          onPress={viewport.jumpToBottom}
          accessibilityLabel="Jump to bottom"
          style={[
            s.jumpBtn,
            { backgroundColor: tokens.colors.bgElevated, borderColor: tokens.colors.borderStrong },
          ]}
        >
          <Text style={{ color: tokens.colors.textPrimary, fontSize: 13 }}>↓</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function DiffViewer({
  threadId,
  onClose,
  title = "Diffs",
  emptyHint = 'No diffs yet. Try sending "review diff".',
  containerStyle,
}: {
  readonly threadId: ThreadId;
  readonly onClose: () => void;
  readonly title?: string;
  readonly emptyHint?: string;
  readonly containerStyle?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const d = useDiffsController(threadId);

  return (
    <View style={[s.diffPanel, containerStyle]}>
      <View style={s.diffHeader}>
        <Text style={[s.diffTitle, { color: tokens.colors.textPrimary }]}>
          {title}
          {d.diffs.length > 0 ? `  +${d.addedCount} / -${d.removedCount}` : ""}
        </Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <Text style={{ color: tokens.colors.textMuted, fontSize: 16 }}>×</Text>
        </Pressable>
      </View>
      {d.activeDiff === undefined ? (
        <Text style={{ color: tokens.colors.textMuted, fontSize: 13 }}>{emptyHint}</Text>
      ) : (
        <>
          <View style={s.diffTabs}>
            {d.diffs.map((item, idx) => (
              <Pressable
                key={item.key}
                onPress={() => d.setSelectedIndex(idx)}
                style={[
                  s.diffTab,
                  {
                    backgroundColor:
                      idx === d.selectedIndex ? tokens.colors.bgSurface : "transparent",
                    borderColor: tokens.colors.borderSubtle,
                  },
                ]}
              >
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 11.5 }}>
                  {item.diff.path.split("/").pop()}
                </Text>
              </Pressable>
            ))}
          </View>
          <ScrollView
            style={[
              s.diffCode,
              { backgroundColor: tokens.colors.bgCode, borderColor: tokens.colors.borderSubtle },
            ]}
          >
            {d.patchLines.map((line, i) => (
              <Text
                key={i}
                style={[
                  s.diffLine,
                  {
                    color: line.startsWith("+")
                      ? tokens.colors.success
                      : line.startsWith("-")
                        ? tokens.colors.danger
                        : tokens.colors.textSecondary,
                  },
                ]}
              >
                {line}
              </Text>
            ))}
          </ScrollView>
        </>
      )}
    </View>
  );
}
