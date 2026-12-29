import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { DesignTokens } from "@chat/core/tokens";
import type { MessageItem, ReasoningItem, ToolCallItem } from "@chat/core/types";
import { messageItemsStyles as styles } from "./message-items.styles.ts";
import { useChatStore } from "./store-hooks.tsx";
import { StreamingMarkdown } from "./streaming-markdown";
import { useTheme } from "./theme-context.tsx";

function statusColor(status: ToolCallItem["status"], tokens: DesignTokens): string {
  switch (status) {
    case "completed":
      return tokens.colors.success;
    case "failed":
      return tokens.colors.danger;
    case "cancelled":
    case "paused":
      return tokens.colors.warning;
    case "pending":
    case "in_progress":
      return tokens.colors.accent;
    default: {
      status satisfies never;
      return tokens.colors.textMuted;
    }
  }
}

function ReasoningView({
  text,
  summary,
  status,
  tokens,
}: Pick<ReasoningItem, "text" | "summary" | "status"> & {
  readonly tokens: DesignTokens;
}) {
  const [expanded, setExpanded] = useState(false);
  const label =
    status === "streaming" ? "Thinking…" : summary.length > 0 ? summary : "Thought process";

  return (
    <View style={styles.disclosureWrap}>
      <Pressable onPress={() => setExpanded((prev) => !prev)} style={styles.disclosureRow}>
        <Text style={[styles.disclosureChevron, { color: tokens.colors.textMuted }]}>
          {expanded ? "▾" : "▸"}
        </Text>
        <Text style={[styles.disclosureLabel, { color: tokens.colors.textSecondary }]}>
          {label}
        </Text>
      </Pressable>
      {expanded && text.length > 0 ? (
        <View style={[styles.disclosureBody, { borderLeftColor: tokens.colors.borderSubtle }]}>
          <Text selectable style={[styles.reasoningText, { color: tokens.colors.textMuted }]}>
            {text}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function ToolCallView({
  item,
  tokens,
}: {
  readonly item: ToolCallItem;
  readonly tokens: DesignTokens;
}) {
  const store = useChatStore();
  const [expanded, setExpanded] = useState(false);
  const diffs = item.content.filter((c) => c.type === "diff");
  const dotColor = statusColor(item.status, tokens);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.colors.bgSurface,
          borderColor: tokens.colors.borderSubtle,
          borderRadius: tokens.radius.md,
        },
      ]}
    >
      <Pressable onPress={() => setExpanded((prev) => !prev)} style={styles.toolHeader}>
        <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
        <Text numberOfLines={1} style={[styles.toolTitle, { color: tokens.colors.textPrimary }]}>
          {item.title.length > 0 ? item.title : item.toolKind}
        </Text>
        <Text style={[styles.toolStatus, { color: tokens.colors.textMuted }]}>
          {item.status.replace("_", " ")}
        </Text>
        {diffs.length > 0 ? (
          <Pressable
            onPress={() => {
              store.dispatch({
                type: "PANEL_OPEN",
                panelId: "diffs",
                payload: { toolCallId: item.id },
              });
            }}
            style={[styles.inlinePill, { backgroundColor: tokens.colors.accentMuted }]}
          >
            <Text style={[styles.inlinePillText, { color: tokens.colors.accent }]}>
              {diffs.length === 1 ? "View diff" : `${diffs.length} diffs`}
            </Text>
          </Pressable>
        ) : null}
      </Pressable>

      {expanded ? (
        <View style={[styles.toolBody, { borderTopColor: tokens.colors.borderSubtle }]}>
          {item.locations.length > 0 ? (
            <Text style={[styles.metaMono, { color: tokens.colors.textMuted }]}>
              {item.locations.join(" · ")}
            </Text>
          ) : null}
          {item.inputText.length > 0 ? (
            <Text
              selectable
              style={[
                styles.monoBox,
                {
                  backgroundColor: tokens.colors.bgCode,
                  color: tokens.colors.textSecondary,
                },
              ]}
            >
              {item.inputText}
            </Text>
          ) : null}
          {item.outputText.length > 0 ? (
            <Text
              selectable
              style={[
                styles.monoBox,
                {
                  backgroundColor: tokens.colors.bgCode,
                  color: tokens.colors.textPrimary,
                },
              ]}
            >
              {item.outputText}
            </Text>
          ) : null}
          {item.content.map((entry, idx) => {
            switch (entry.type) {
              case "text":
                return (
                  <Text
                    key={idx}
                    selectable
                    style={[styles.toolContentText, { color: tokens.colors.textSecondary }]}
                  >
                    {entry.text}
                  </Text>
                );
              case "diff":
                return (
                  <View
                    key={idx}
                    style={[
                      styles.diffRow,
                      {
                        backgroundColor: tokens.colors.bgCode,
                        borderColor: tokens.colors.borderSubtle,
                      },
                    ]}
                  >
                    <Text style={[styles.metaMono, { color: tokens.colors.textPrimary }]}>
                      {entry.diff.operation.toUpperCase()} {entry.diff.path}
                    </Text>
                  </View>
                );
              case "terminal":
                return (
                  <Text key={idx} style={[styles.metaMono, { color: tokens.colors.textMuted }]}>
                    Terminal: {entry.terminalId}
                  </Text>
                );
              case "resource":
                return (
                  <Text key={idx} style={[styles.metaMono, { color: tokens.colors.accent }]}>
                    {entry.name} ({entry.uri})
                  </Text>
                );
              default: {
                entry satisfies never;
                return null;
              }
            }
          })}
        </View>
      ) : null}
    </View>
  );
}

export function MessageItemView({
  item,
  streaming = false,
}: {
  readonly item: MessageItem;
  readonly streaming?: boolean;
}) {
  const { tokens } = useTheme();

  switch (item.kind) {
    case "text":
      return <StreamingMarkdown text={item.text} streaming={streaming} />;

    case "reasoning":
      return (
        <ReasoningView
          text={item.text}
          summary={item.summary}
          status={item.status}
          tokens={tokens}
        />
      );

    case "tool_call":
      return <ToolCallView item={item} tokens={tokens} />;

    case "terminal":
      return (
        <View
          style={[
            styles.card,
            {
              backgroundColor: tokens.colors.bgCode,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
            },
          ]}
        >
          <View
            style={[
              styles.toolHeader,
              styles.toolHeaderDivider,
              { borderBottomColor: tokens.colors.borderSubtle },
            ]}
          >
            <Text style={[styles.metaMono, { color: tokens.colors.textPrimary, flex: 1 }]}>
              $ {item.command || "terminal"}
            </Text>
            {item.exitCode !== null ? (
              <Text
                style={[
                  styles.metaMono,
                  { color: item.exitCode === 0 ? tokens.colors.success : tokens.colors.danger },
                ]}
              >
                exit {item.exitCode}
              </Text>
            ) : null}
          </View>
          {item.output.length > 0 ? (
            <Text
              selectable
              style={[styles.terminalOutput, { color: tokens.colors.textSecondary }]}
            >
              {item.output}
            </Text>
          ) : null}
        </View>
      );

    case "plan":
      return (
        <View
          style={[
            styles.card,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              padding: 12,
              gap: 6,
            },
          ]}
        >
          <Text style={[styles.sectionLabel, { color: tokens.colors.textMuted }]}>PLAN</Text>
          {item.format === "items" ? (
            item.entries.map((step) => (
              <View key={step.id} style={styles.planRow}>
                <Text
                  style={[
                    styles.planCheck,
                    {
                      color:
                        step.status === "completed"
                          ? tokens.colors.success
                          : step.status === "in_progress"
                            ? tokens.colors.accent
                            : tokens.colors.textMuted,
                    },
                  ]}
                >
                  {step.status === "completed" ? "✓" : step.status === "in_progress" ? "●" : "○"}
                </Text>
                <Text
                  style={[
                    styles.planText,
                    {
                      color:
                        step.status === "completed"
                          ? tokens.colors.textSecondary
                          : tokens.colors.textPrimary,
                    },
                  ]}
                >
                  {step.content}
                </Text>
              </View>
            ))
          ) : (
            <StreamingMarkdown text={item.content} />
          )}
        </View>
      );

    case "citation":
      return (
        <Pressable
          onPress={() => {
            if (item.url.length > 0) {
              void Linking.openURL(item.url).catch(() => {});
            }
          }}
          style={[
            styles.citationChip,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
            },
          ]}
        >
          <Text numberOfLines={1} style={[styles.citationText, { color: tokens.colors.accent }]}>
            ↗ {item.title || item.url}
          </Text>
        </Pressable>
      );

    case "subagent":
      return (
        <View
          style={[
            styles.card,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              paddingHorizontal: 12,
              paddingVertical: 8,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
            },
          ]}
        >
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor:
                  item.state === "running"
                    ? tokens.colors.accent
                    : item.state === "error"
                      ? tokens.colors.danger
                      : tokens.colors.success,
              },
            ]}
          />
          <Text style={[styles.toolTitle, { color: tokens.colors.textPrimary }]}>
            Subagent: {item.title || item.sessionId}
          </Text>
          <Text style={[styles.toolStatus, { color: tokens.colors.textMuted }]}>{item.state}</Text>
        </View>
      );

    case "notice": {
      const borderColor =
        item.level === "error"
          ? tokens.colors.danger
          : item.level === "warning"
            ? tokens.colors.warning
            : tokens.colors.borderStrong;
      return (
        <View
          style={[
            styles.notice,
            {
              borderLeftColor: borderColor,
              backgroundColor: tokens.colors.bgSurface,
            },
          ]}
        >
          <Text style={[styles.noticeText, { color: tokens.colors.textSecondary }]}>
            {item.message}
          </Text>
        </View>
      );
    }

    case "attachment":
      return (
        <View
          style={[
            styles.citationChip,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
            },
          ]}
        >
          <Text style={[styles.citationText, { color: tokens.colors.textSecondary }]}>
            📎 {item.name}
          </Text>
        </View>
      );

    default: {
      item satisfies never;
      return null;
    }
  }
}
