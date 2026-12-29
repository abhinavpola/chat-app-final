import { Pressable, Text, TextInput, View } from "react-native";
import type { AttachmentItem, QueuedMessage } from "@chat/core/types";
import { formatBytes, triggerHaptic } from "./native-media.ts";
import type { FolioPalette } from "./theme.ts";
import { composerBarStyles as s } from "./composer-bar.styles.ts";

export function FolioComposerBar(props: {
  readonly palette: FolioPalette;
  readonly text: string;
  readonly onChangeText: (text: string) => void;
  readonly attachments: readonly AttachmentItem[];
  readonly onRemoveAttachment: (id: string) => void;
  readonly queued: readonly QueuedMessage[];
  readonly onRemoveQueued: (id: string) => void;
  readonly isStreaming: boolean;
  readonly webSearchEnabled: boolean;
  readonly deepReasoningEnabled: boolean;
  readonly onToggleWebSearch: () => void;
  readonly onToggleDeepReasoning: () => void;
  readonly onOpenAttach: () => void;
  readonly onOpenVoice: () => void;
  readonly onSubmit: () => void;
  readonly onStop: () => void;
}) {
  const {
    palette,
    text,
    onChangeText,
    attachments,
    onRemoveAttachment,
    queued,
    onRemoveQueued,
    isStreaming,
    webSearchEnabled,
    deepReasoningEnabled,
    onToggleWebSearch,
    onToggleDeepReasoning,
    onOpenAttach,
    onOpenVoice,
    onSubmit,
    onStop,
  } = props;

  const canSend = text.trim().length > 0 || attachments.length > 0;

  return (
    <View style={[s.outer, { backgroundColor: palette.canvas }]}>
      {queued.length > 0 && (
        <View
          style={[
            s.queueBanner,
            { backgroundColor: palette.surfaceSubtle, borderColor: palette.hairline },
          ]}
        >
          <Text numberOfLines={1} style={[s.queueText, { color: palette.inkSecondary }]}>
            Queued ({queued.length}): {queued[0]?.text}
          </Text>
          <Pressable
            onPress={() => {
              const first = queued[0];
              if (first !== undefined) onRemoveQueued(first.id);
            }}
          >
            <Text style={[s.attachRemove, { color: palette.inkMuted }]}>×</Text>
          </Pressable>
        </View>
      )}

      <View
        style={[s.card, { backgroundColor: palette.surface, borderColor: palette.hairlineStrong }]}
      >
        {attachments.length > 0 && (
          <View style={s.attachStrip}>
            {attachments.map((att) => (
              <View
                key={att.id}
                style={[
                  s.attachPill,
                  { backgroundColor: palette.surfaceSubtle, borderColor: palette.hairline },
                ]}
              >
                <Text numberOfLines={1} style={[s.attachName, { color: palette.ink }]}>
                  {att.name}
                  {att.sizeBytes !== null ? ` · ${formatBytes(att.sizeBytes)}` : ""}
                </Text>
                <Pressable onPress={() => onRemoveAttachment(att.id)}>
                  <Text style={[s.attachRemove, { color: palette.inkMuted }]}>×</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <TextInput
          value={text}
          onChangeText={onChangeText}
          placeholder="Ask Hermes anything…"
          placeholderTextColor={palette.inkMuted}
          multiline
          onSubmitEditing={() => {
            if (canSend) onSubmit();
          }}
          style={[s.input, { color: palette.ink }]}
        />

        <View style={s.toolbar}>
          <View style={s.leftTools}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Attach file or photo"
              onPress={() => {
                triggerHaptic("light");
                onOpenAttach();
              }}
              style={[
                s.plusBtn,
                { backgroundColor: palette.surfaceSubtle, borderColor: palette.hairline },
              ]}
            >
              <Text style={[s.plusText, { color: palette.ink }]}>+</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic("light");
                onToggleWebSearch();
              }}
              style={[
                s.togglePill,
                {
                  backgroundColor: webSearchEnabled ? palette.sageSoft : palette.canvas,
                  borderColor: webSearchEnabled ? palette.sage : palette.hairline,
                },
              ]}
            >
              <Text
                style={[
                  s.toggleText,
                  { color: webSearchEnabled ? palette.sage : palette.inkMuted },
                ]}
              >
                Web
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic("light");
                onToggleDeepReasoning();
              }}
              style={[
                s.togglePill,
                {
                  backgroundColor: deepReasoningEnabled ? palette.accentSoft : palette.canvas,
                  borderColor: deepReasoningEnabled ? palette.accent : palette.hairline,
                },
              ]}
            >
              <Text
                style={[
                  s.toggleText,
                  { color: deepReasoningEnabled ? palette.accent : palette.inkMuted },
                ]}
              >
                Think
              </Text>
            </Pressable>
          </View>

          <View style={s.rightTools}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Voice dictation"
              onPress={() => {
                triggerHaptic("medium");
                onOpenVoice();
              }}
              style={[
                s.voiceBtn,
                { backgroundColor: palette.surfaceSubtle, borderColor: palette.hairline },
              ]}
            >
              <Text style={[s.voiceText, { color: palette.ink }]}>Voice</Text>
            </Pressable>

            {isStreaming && !canSend ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stop response"
                onPress={() => {
                  triggerHaptic("medium");
                  onStop();
                }}
                style={[s.sendBtn, { backgroundColor: palette.ink }]}
              >
                <Text style={[s.sendArrow, { color: palette.canvas }]}>■</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send message"
                disabled={!canSend}
                onPress={() => {
                  if (!canSend) return;
                  triggerHaptic("light");
                  onSubmit();
                }}
                style={[
                  s.sendBtn,
                  {
                    backgroundColor: canSend ? palette.accent : palette.surfaceSubtle,
                  },
                ]}
              >
                <Text
                  style={[s.sendArrow, { color: canSend ? palette.accentInk : palette.inkMuted }]}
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
