import { useState } from "react";
import { Linking, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type {
  AttachmentItem,
  CitationItem,
  MessageNode,
  ReasoningItem,
  ToolCallItem,
} from "@chat/core/types";
import { useMessageController } from "@chat/react/message-hooks";
import { StreamingMarkdown } from "@chat/ui/streaming-markdown";
import { formatBytes, speakText, stopSpeaking, triggerHaptic } from "./native-media.ts";
import type { FolioPalette } from "./theme.ts";
import { messageCardStyles as s } from "./message-card.styles.ts";

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function fileTag(mime: string, name: string): string {
  if (mime.startsWith("image/")) return "IMG";
  if (mime.includes("pdf") || name.endsWith(".pdf")) return "PDF";
  if (mime.includes("csv") || name.endsWith(".csv")) return "CSV";
  return "DOC";
}

export function FolioMessageCard(props: {
  readonly threadId: string;
  readonly node: MessageNode;
  readonly palette: FolioPalette;
}) {
  const { threadId, node, palette } = props;
  const ctrl = useMessageController(threadId, node.id);
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [copied, setCopied] = useState(false);

  const textParts: string[] = [];
  const attachments: AttachmentItem[] = [];
  const citations: CitationItem[] = [];
  const reasonings: ReasoningItem[] = [];
  const tools: ToolCallItem[] = [];
  const notices: string[] = [];

  for (const id of node.itemOrder) {
    const item = node.items[id];
    if (item === undefined) continue;
    if (item.kind === "text") textParts.push(item.text);
    else if (item.kind === "attachment") attachments.push(item);
    else if (item.kind === "citation") citations.push(item);
    else if (item.kind === "reasoning") reasonings.push(item);
    else if (item.kind === "tool_call") tools.push(item);
    else if (item.kind === "notice") notices.push(item.message);
  }
  const fullText = textParts.join("\n");

  if (node.role === "user") {
    return (
      <View style={s.userWrap}>
        <View
          style={[
            s.userCard,
            {
              backgroundColor: palette.surfaceUser,
              borderColor: palette.hairline,
              borderLeftColor: palette.accent,
            },
          ]}
        >
          {attachments.length > 0 && (
            <View style={s.attachRow}>
              {attachments.map((att) => (
                <View
                  key={att.id}
                  style={[
                    s.attachChip,
                    { backgroundColor: palette.surface, borderColor: palette.hairline },
                  ]}
                >
                  <Text
                    style={[s.attachTag, { color: palette.accent, fontFamily: palette.monoFont }]}
                  >
                    {fileTag(att.mimeType, att.name)}
                  </Text>
                  <Text numberOfLines={1} style={[s.attachName, { color: palette.ink }]}>
                    {att.name}
                  </Text>
                  {att.sizeBytes !== null && (
                    <Text style={[s.attachSize, { color: palette.inkMuted }]}>
                      {formatBytes(att.sizeBytes)}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          )}

          {ctrl.editing ? (
            <View
              style={[
                s.editBox,
                { backgroundColor: palette.surface, borderColor: palette.hairlineStrong },
              ]}
            >
              <TextInput
                value={ctrl.editDraft}
                onChangeText={ctrl.setEditDraft}
                multiline
                style={[s.editInput, { color: palette.ink }]}
              />
              <View style={s.editActions}>
                <Pressable
                  onPress={ctrl.cancelEdit}
                  style={[s.actionChip, { borderColor: palette.hairline }]}
                >
                  <Text style={[s.actionText, { color: palette.inkMuted }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={ctrl.commitEditAndFork}
                  style={[
                    s.actionChip,
                    { backgroundColor: palette.accent, borderColor: palette.accent },
                  ]}
                >
                  <Text style={[s.actionText, { color: palette.accentInk }]}>Save &amp; Fork</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Text style={[s.userText, { color: palette.ink }]}>{fullText}</Text>
          )}

          {!ctrl.editing && (
            <View style={s.actionRow}>
              {ctrl.siblings !== null && ctrl.siblings.total > 1 && (
                <Pressable
                  onPress={() => ctrl.switchBranch(-1)}
                  style={[s.actionChip, { borderColor: palette.hairline }]}
                >
                  <Text style={[s.actionText, { color: palette.inkMuted }]}>
                    &lt; {ctrl.siblings.index + 1}/{ctrl.siblings.total} &gt;
                  </Text>
                </Pressable>
              )}
              <Pressable
                onPress={ctrl.startEdit}
                style={[s.actionChip, { borderColor: palette.hairline }]}
              >
                <Text style={[s.actionText, { color: palette.inkMuted }]}>Edit</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={s.assistantWrap}>
      <View style={s.assistantMetaRow}>
        <View style={s.assistantLabelRow}>
          <View style={[s.monogram, { backgroundColor: palette.accentSoft }]}>
            <Text
              style={[s.monogramText, { color: palette.accent, fontFamily: palette.serifFont }]}
            >
              H
            </Text>
          </View>
          <Text style={[s.assistantName, { color: palette.ink }]}>Hermes</Text>
        </View>
        {node.status === "streaming" && (
          <Text style={[s.streamingBadge, { color: palette.accent }]}>Writing…</Text>
        )}
      </View>

      {reasonings.map((r) => (
        <Pressable
          key={r.id}
          onPress={() => setReasoningOpen((v) => !v)}
          style={[
            s.reasoningPill,
            { backgroundColor: palette.surfaceSubtle, borderColor: palette.hairline },
          ]}
        >
          <Text style={[s.reasoningHeader, { color: palette.inkMuted }]}>
            {r.summary ?? "Thought process"} {reasoningOpen ? "▾" : "▸"}
          </Text>
          {reasoningOpen && (
            <Text style={[s.reasoningBody, { color: palette.inkSecondary }]}>{r.text}</Text>
          )}
        </Pressable>
      ))}

      {tools.map((t) => (
        <View
          key={t.id}
          style={[s.toolStrip, { backgroundColor: palette.surface, borderColor: palette.hairline }]}
        >
          <View
            style={[
              s.toolDot,
              { backgroundColor: t.status === "completed" ? palette.sage : palette.amber },
            ]}
          />
          <Text
            numberOfLines={1}
            style={[s.toolTitle, { color: palette.inkSecondary, fontFamily: palette.monoFont }]}
          >
            {t.title}
          </Text>
        </View>
      ))}

      {citations.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.citationScroll}
          contentContainerStyle={s.citationRow}
        >
          {citations.map((c, idx) => (
            <Pressable
              key={c.id}
              onPress={() => void Linking.openURL(c.url).catch(() => {})}
              style={[
                s.citationCard,
                { backgroundColor: palette.surface, borderColor: palette.hairline },
              ]}
            >
              <View style={s.citationTop}>
                <Text
                  style={[
                    s.citationNum,
                    {
                      backgroundColor: palette.sageSoft,
                      color: palette.sage,
                      fontFamily: palette.monoFont,
                    },
                  ]}
                >
                  {idx + 1}
                </Text>
                <Text numberOfLines={1} style={[s.citationDomain, { color: palette.inkMuted }]}>
                  {extractDomain(c.url)}
                </Text>
              </View>
              <Text numberOfLines={2} style={[s.citationTitle, { color: palette.ink }]}>
                {c.title}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {notices.map((msg, i) => (
        <View
          key={i}
          style={[
            s.noticeBox,
            { backgroundColor: palette.amberSoft, borderColor: palette.amber + "55" },
          ]}
        >
          <Text style={[s.noticeText, { color: palette.ink }]}>{msg}</Text>
        </View>
      ))}

      {fullText.length > 0 && (
        <StreamingMarkdown text={fullText} streaming={node.status === "streaming"} />
      )}

      {node.errorMessage !== null && (
        <View
          style={[
            s.noticeBox,
            { backgroundColor: palette.accentSoft, borderColor: palette.danger },
          ]}
        >
          <Text style={[s.noticeText, { color: palette.danger }]}>{node.errorMessage}</Text>
        </View>
      )}

      {node.status !== "streaming" && fullText.length > 0 && (
        <View style={s.actionRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerHaptic("light");
              if (speaking) {
                stopSpeaking();
                setSpeaking(false);
              } else {
                setSpeaking(true);
                speakText(fullText, () => setSpeaking(false));
              }
            }}
            style={[
              s.actionChip,
              {
                backgroundColor: speaking ? palette.sageSoft : palette.surface,
                borderColor: speaking ? palette.sage : palette.hairline,
              },
            ]}
          >
            <Text style={[s.actionText, { color: speaking ? palette.sage : palette.inkMuted }]}>
              {speaking ? "Stop Audio" : "Speak"}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerHaptic("light");
              if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
                void navigator.clipboard.writeText(fullText).catch(() => {});
              }
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
            style={[
              s.actionChip,
              { backgroundColor: palette.surface, borderColor: palette.hairline },
            ]}
          >
            <Text style={[s.actionText, { color: palette.inkMuted }]}>
              {copied ? "Copied" : "Copy"}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerHaptic("light");
              ctrl.replay();
            }}
            style={[
              s.actionChip,
              { backgroundColor: palette.surface, borderColor: palette.hairline },
            ]}
          >
            <Text style={[s.actionText, { color: palette.inkMuted }]}>Regenerate</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
