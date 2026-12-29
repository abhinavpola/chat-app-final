import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { getActivePath } from "@chat/core/dag";
import { createId as nextId } from "@chat/core/primitives";
import type { ThreadId } from "@chat/core/types";
import { MessageItemView } from "./message-items.tsx";
import { sideChatSheetStyles as styles } from "./side-chat-sheet.styles.ts";
import { useChatStore, useStoreSelector } from "./store-hooks.tsx";
import { useTheme } from "./theme-context.tsx";

export function SideChatSheet({ threadId }: { readonly threadId: ThreadId }) {
  const store = useChatStore();
  const { tokens } = useTheme();
  const [draft, setDraft] = useState("");

  const activeSideChatId = useStoreSelector((s) => s.threads[threadId]?.activeSideChatId ?? null);
  const sideChat = useStoreSelector((s) => {
    const scId = s.threads[threadId]?.activeSideChatId;
    return scId !== null && scId !== undefined ? s.sideChats[scId] : undefined;
  });

  if (activeSideChatId === null || sideChat === undefined) {
    return null;
  }

  const messages = getActivePath(sideChat);
  const isRunning = sideChat.run.status !== "idle";

  const submit = () => {
    const trimmed = draft.trim();
    if (trimmed.length === 0 || isRunning) return;
    setDraft("");
    store.dispatch({
      type: "SIDE_CHAT_SUBMIT",
      sideChatId: sideChat.id,
      text: trimmed,
      userNodeId: nextId("su"),
      assistantNodeId: nextId("sa"),
      runId: nextId("sr"),
      now: Date.now(),
    });
  };

  return (
    <View
      style={[
        styles.sheet,
        {
          backgroundColor: tokens.colors.bgElevated,
          borderColor: tokens.colors.borderStrong,
          borderRadius: tokens.radius.lg,
        },
      ]}
    >
      <View style={[styles.header, { borderBottomColor: tokens.colors.borderSubtle }]}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: tokens.colors.textPrimary }]}>Side chat</Text>
          {sideChat.anchorQuote !== null ? (
            <Text numberOfLines={1} style={[styles.quote, { color: tokens.colors.textMuted }]}>
              “{sideChat.anchorQuote}”
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={() => store.dispatch({ type: "SIDE_CHAT_CLOSE", threadId })}
          hitSlop={8}
        >
          <Text style={[styles.close, { color: tokens.colors.textSecondary }]}>✕</Text>
        </Pressable>
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        {messages.length === 0 ? (
          <Text style={[styles.empty, { color: tokens.colors.textMuted }]}>
            Ask a quick follow-up without cluttering the main thread.
          </Text>
        ) : (
          messages.map((node) => (
            <View
              key={node.id}
              style={[
                styles.msg,
                node.role === "user"
                  ? {
                      backgroundColor: tokens.colors.bgUserBubble,
                      alignSelf: "flex-end",
                      borderRadius: tokens.radius.md,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                    }
                  : { alignSelf: "stretch" },
              ]}
            >
              {node.itemOrder.map((id) => {
                const item = node.items[id];
                return item !== undefined ? <MessageItemView key={id} item={item} /> : null;
              })}
            </View>
          ))
        )}
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: tokens.colors.borderSubtle }]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Ask about this message…"
          placeholderTextColor={tokens.colors.textMuted}
          onSubmitEditing={submit}
          style={[
            styles.input,
            {
              color: tokens.colors.textPrimary,
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
            },
          ]}
        />
        {isRunning ? (
          <Pressable
            onPress={() =>
              store.dispatch({
                type: "SIDE_CHAT_STOP",
                sideChatId: sideChat.id,
                now: Date.now(),
              })
            }
            style={[styles.btn, { backgroundColor: tokens.colors.danger }]}
          >
            <Text style={styles.btnText}>Stop</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={submit}
            disabled={draft.trim().length === 0}
            style={[
              styles.btn,
              {
                backgroundColor:
                  draft.trim().length > 0 ? tokens.colors.accent : tokens.colors.bgSurfaceHover,
              },
            ]}
          >
            <Text style={styles.btnText}>Ask</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
