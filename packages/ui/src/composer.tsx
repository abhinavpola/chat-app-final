import { useState, type ComponentRef, type Ref } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { ThreadId } from "@chat/core/types";
import { composerStyles as styles } from "./composer.styles.ts";
import { type AdapterOption, useComposerController } from "./primitives.ts";
import { useTheme } from "./theme-context.tsx";

export function Composer({
  threadId,
  adapters = [],
  inputRef,
}: {
  readonly threadId: ThreadId;
  readonly adapters?: readonly AdapterOption[];
  readonly inputRef?: Ref<ComponentRef<typeof TextInput>>;
}) {
  const { tokens } = useTheme();
  const [pickerOpen, setPickerOpen] = useState(false);
  const {
    focused,
    isRunning,
    canSend,
    queue,
    activeAdapter,
    editingQueueId,
    queueDraft,
    setQueueDraft,
    submit,
    stop,
    setAdapter,
    startQueueEdit,
    commitQueueEdit,
    removeQueueItem,
    inputProps,
    webInputReset,
  } = useComposerController(threadId, adapters);

  return (
    <View style={styles.outer}>
      {queue.length > 0 ? (
        <View
          style={[
            styles.queueBox,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
            },
          ]}
        >
          <Text style={[styles.queueHeader, { color: tokens.colors.textMuted }]}>
            QUEUED ({queue.length})
          </Text>
          {queue.map((item) => (
            <View key={item.id} style={styles.queueRow}>
              {editingQueueId === item.id ? (
                <View style={styles.queueEditRow}>
                  <TextInput
                    value={queueDraft}
                    onChangeText={setQueueDraft}
                    autoFocus
                    onSubmitEditing={() => commitQueueEdit(item.id)}
                    style={[
                      styles.queueEditInput,
                      {
                        color: tokens.colors.textPrimary,
                        borderColor: tokens.colors.borderStrong,
                        backgroundColor: tokens.colors.bgApp,
                      },
                    ]}
                  />
                  <Pressable
                    onPress={() => commitQueueEdit(item.id)}
                    hitSlop={6}
                    style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
                  >
                    <Text style={[styles.queueAction, { color: tokens.colors.accent }]}>Save</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <Text
                    numberOfLines={1}
                    style={[styles.queueText, { color: tokens.colors.textSecondary }]}
                  >
                    {item.text}
                  </Text>
                  <Pressable
                    onPress={() => startQueueEdit(item.id, item.text)}
                    hitSlop={6}
                    style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
                  >
                    <Text style={[styles.queueAction, { color: tokens.colors.textMuted }]}>
                      Edit
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => removeQueueItem(item.id)}
                    hitSlop={6}
                    style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
                  >
                    <Text style={[styles.queueAction, { color: tokens.colors.danger }]}>×</Text>
                  </Pressable>
                </>
              )}
            </View>
          ))}
        </View>
      ) : null}

      <View
        style={[
          styles.composerBox,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderColor: focused ? tokens.colors.borderStrong : tokens.colors.borderSubtle,
            borderRadius: 20,
          },
        ]}
      >
        <TextInput
          ref={inputRef}
          {...inputProps}
          placeholder={isRunning ? "Queue a follow-up message…" : "Send a message…"}
          placeholderTextColor={tokens.colors.textMuted}
          style={[
            styles.input,
            {
              color: tokens.colors.textPrimary,
              fontSize: tokens.font.sizeMd,
              lineHeight: tokens.font.lineHeightMd,
            },
            webInputReset,
          ]}
        />

        <View style={styles.toolbar}>
          <View style={styles.toolbarLeft}>
            {activeAdapter !== undefined ? (
              <>
                <Pressable
                  onPress={() => setPickerOpen((prev) => !prev)}
                  style={({ pressed }) => [
                    styles.adapterTrigger,
                    {
                      backgroundColor:
                        pickerOpen || pressed ? tokens.colors.bgSurfaceHover : "transparent",
                      borderColor: tokens.colors.borderSubtle,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.adapterDot,
                      {
                        backgroundColor: isRunning ? tokens.colors.warning : tokens.colors.success,
                      },
                    ]}
                  />
                  <Text style={[styles.adapterTriggerText, { color: tokens.colors.textPrimary }]}>
                    {activeAdapter.name}
                  </Text>
                  <Text style={[styles.adapterChevron, { color: tokens.colors.textMuted }]}>▾</Text>
                </Pressable>

                {pickerOpen ? (
                  <View
                    style={[
                      styles.adapterMenu,
                      {
                        backgroundColor: tokens.colors.bgElevated,
                        borderColor: tokens.colors.borderStrong,
                      },
                    ]}
                  >
                    {adapters.map((adapter) => {
                      const selected = adapter.id === activeAdapter.id;
                      return (
                        <Pressable
                          key={adapter.id}
                          onPress={() => {
                            setPickerOpen(false);
                            setAdapter(adapter);
                          }}
                          style={({ pressed }) => [
                            styles.adapterOption,
                            {
                              backgroundColor: selected
                                ? tokens.colors.accentMuted
                                : pressed
                                  ? tokens.colors.bgSurfaceHover
                                  : "transparent",
                              opacity: pressed ? 0.85 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.adapterOptionTitle,
                              { color: tokens.colors.textPrimary },
                            ]}
                          >
                            {adapter.name}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[styles.adapterOptionMeta, { color: tokens.colors.textMuted }]}
                          >
                            {adapter.defaultModelId}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </>
            ) : null}
          </View>

          <View style={styles.controls}>
            {isRunning ? (
              <Pressable
                onPress={stop}
                style={({ pressed }) => [
                  styles.stopBtn,
                  {
                    backgroundColor: tokens.colors.bgSurfaceHover,
                    borderColor: tokens.colors.borderStrong,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <View style={[styles.stopSquare, { backgroundColor: tokens.colors.danger }]} />
                <Text style={[styles.stopBtnText, { color: tokens.colors.textPrimary }]}>Stop</Text>
              </Pressable>
            ) : null}

            {isRunning ? (
              <Pressable
                disabled={!canSend}
                onPress={submit}
                style={({ pressed }) => [
                  styles.queueBtn,
                  {
                    backgroundColor: canSend ? tokens.colors.accent : tokens.colors.bgSurfaceHover,
                    opacity: pressed && canSend ? 0.78 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.queueBtnText,
                    { color: canSend ? tokens.colors.accentFg : tokens.colors.textMuted },
                  ]}
                >
                  Queue
                </Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityLabel="Send"
                disabled={!canSend}
                onPress={submit}
                style={({ pressed }) => [
                  styles.sendCircle,
                  {
                    backgroundColor: canSend ? tokens.colors.accent : tokens.colors.bgSurfaceHover,
                    opacity: pressed && canSend ? 0.78 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.sendArrow,
                    { color: canSend ? tokens.colors.accentFg : tokens.colors.textMuted },
                  ]}
                >
                  ↑
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}
