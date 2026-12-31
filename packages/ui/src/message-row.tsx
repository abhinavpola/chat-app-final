import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { NodeId, ThreadId } from "@chat/core/types";
import { MessageItemView } from "./message-items.tsx";
import { messageRowStyles as styles } from "./message-row.styles.ts";
import { useMessageController } from "./primitives.ts";
import { useTheme } from "./theme-context.tsx";

export function MessageRow({
  threadId,
  nodeId,
}: {
  readonly threadId: ThreadId;
  readonly nodeId: NodeId;
}) {
  const { tokens } = useTheme();
  const [hovered, setHovered] = useState(false);
  const {
    node,
    siblings,
    isUser,
    isStreaming,
    copied,
    editing,
    editDraft: draft,
    setEditDraft: setDraft,
    startEdit,
    cancelEdit,
    commitEditAndFork,
    replay: handleReplay,
    openSideChat: handleOpenSideChat,
    copy: handleCopy,
    switchBranch,
  } = useMessageController(threadId, nodeId);

  if (node === undefined) return null;

  const setEditing = (next: boolean) => {
    if (!next) cancelEdit();
  };

  const showActions = hovered || editing || (siblings !== null && siblings.total > 1);

  return (
    <Pressable
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={[styles.row, isUser ? styles.rowUser : styles.rowAssistant]}
    >
      <View style={[styles.messageColumn, isUser && styles.messageColumnUser]}>
        <View
          style={[
            styles.bubble,
            isUser
              ? [
                  styles.userBubble,
                  {
                    backgroundColor: tokens.colors.bgUserBubble,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.lg,
                  },
                ]
              : styles.assistantColumn,
          ]}
        >
          {editing ? (
            <View style={styles.editBox}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                multiline
                autoFocus
                style={[
                  styles.editInput,
                  {
                    color: tokens.colors.textPrimary,
                    borderColor: tokens.colors.borderStrong,
                    backgroundColor: tokens.colors.bgApp,
                  },
                ]}
              />
              <View style={styles.editActions}>
                <Pressable
                  onPress={() => setEditing(false)}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { borderColor: tokens.colors.borderSubtle, opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <Text style={[styles.smallBtnText, { color: tokens.colors.textSecondary }]}>
                    Cancel
                  </Text>
                </Pressable>
                <Pressable
                  onPress={commitEditAndFork}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { backgroundColor: tokens.colors.accent, opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <Text style={[styles.smallBtnText, { color: tokens.colors.accentFg }]}>
                    Save & Fork
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.itemsStack}>
              {node.itemOrder.map((itemId) => {
                const item = node.items[itemId];
                if (item === undefined) return null;
                return <MessageItemView key={itemId} item={item} streaming={isStreaming} />;
              })}

              {node.status === "streaming" && node.itemOrder.length === 0 ? (
                <Text style={[styles.statusHint, { color: tokens.colors.textMuted }]}>
                  Thinking…
                </Text>
              ) : null}

              {node.status === "cancelled" ? (
                <Text style={[styles.statusHint, { color: tokens.colors.textMuted }]}>Stopped</Text>
              ) : null}

              {node.status === "error" && node.errorMessage !== null ? (
                <Text style={[styles.statusHint, { color: tokens.colors.danger }]}>
                  {node.errorMessage}
                </Text>
              ) : null}
            </View>
          )}
        </View>

        <View
          style={[
            styles.actionBar,
            isUser && styles.actionBarRight,
            { opacity: showActions ? 1 : 0.48 },
          ]}
        >
          {siblings !== null && siblings.total > 1 ? (
            <View style={styles.branchPicker}>
              <Pressable
                disabled={siblings.index <= 0}
                onPress={() => switchBranch(-1)}
                hitSlop={6}
              >
                <Text
                  style={[
                    styles.actionText,
                    {
                      color:
                        siblings.index > 0 ? tokens.colors.textSecondary : tokens.colors.textMuted,
                    },
                  ]}
                >
                  ‹
                </Text>
              </Pressable>
              <Text style={[styles.actionText, { color: tokens.colors.textMuted }]}>
                {siblings.index + 1}/{siblings.total}
              </Text>
              <Pressable
                disabled={siblings.index >= siblings.total - 1}
                onPress={() => switchBranch(1)}
                hitSlop={6}
              >
                <Text
                  style={[
                    styles.actionText,
                    {
                      color:
                        siblings.index < siblings.total - 1
                          ? tokens.colors.textSecondary
                          : tokens.colors.textMuted,
                    },
                  ]}
                >
                  ›
                </Text>
              </Pressable>
            </View>
          ) : null}

          <Pressable
            onPress={handleCopy}
            hitSlop={6}
            style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
          >
            <Text style={[styles.actionText, { color: tokens.colors.textMuted }]}>
              {copied ? "Copied" : "Copy"}
            </Text>
          </Pressable>

          {isUser ? (
            <Pressable
              onPress={startEdit}
              hitSlop={6}
              style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
            >
              <Text style={[styles.actionText, { color: tokens.colors.textMuted }]}>Edit</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={handleReplay}
              hitSlop={6}
              style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
            >
              <Text style={[styles.actionText, { color: tokens.colors.textMuted }]}>Replay</Text>
            </Pressable>
          )}

          <Pressable
            onPress={handleOpenSideChat}
            hitSlop={6}
            style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
          >
            <Text style={[styles.actionText, { color: tokens.colors.textMuted }]}>Side chat</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}
