import { Pressable, ScrollView, Text, View } from "react-native";
import type { PanelContext } from "@chat/core/contracts";
import { useDiffsController } from "@chat/ui/primitives";
import { useTheme } from "@chat/ui/theme-context";
import { diffsPanelStyles as styles } from "./diffs-panel.styles.ts";
import type { WorkbenchPanelDefinition } from "./panel-registry.ts";

function DiffsPanelView({ ctx }: { readonly ctx: PanelContext }) {
  const { tokens } = useTheme();
  const {
    diffs,
    selectedIndex,
    setSelectedIndex,
    activeDiff,
    patchLines,
    addedCount,
    removedCount,
  } = useDiffsController(ctx.threadId);

  if (diffs.length === 0 || activeDiff === undefined) {
    return (
      <View style={styles.empty}>
        <Text style={[styles.emptyTitle, { color: tokens.colors.textPrimary }]}>No diffs yet</Text>
        <Text style={[styles.emptyText, { color: tokens.colors.textMuted }]}>
          File changes reported by ACP v2 coding agents appear here automatically.
        </Text>
      </View>
    );
  }

  const safeIdx = selectedIndex;
  const active = activeDiff;

  return (
    <View style={styles.root}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.fileTabs, { borderBottomColor: tokens.colors.borderSubtle }]}
        contentContainerStyle={styles.fileTabsContent}
      >
        {diffs.map((entry, idx) => {
          const isSelected = idx === safeIdx;
          const shortName = entry.diff.path.split("/").pop() ?? entry.diff.path;
          return (
            <Pressable
              key={entry.key}
              onPress={() => setSelectedIndex(idx)}
              style={[
                styles.fileTab,
                {
                  backgroundColor: isSelected ? tokens.colors.bgSurfaceHover : "transparent",
                  borderColor: isSelected ? tokens.colors.borderStrong : "transparent",
                },
              ]}
            >
              <Text
                style={[
                  styles.opBadge,
                  {
                    color:
                      entry.diff.operation === "add"
                        ? tokens.colors.success
                        : entry.diff.operation === "delete"
                          ? tokens.colors.danger
                          : tokens.colors.warning,
                  },
                ]}
              >
                {entry.diff.operation[0]?.toUpperCase()}
              </Text>
              <Text style={[styles.fileTabText, { color: tokens.colors.textPrimary }]}>
                {shortName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={[styles.pathBar, { borderBottomColor: tokens.colors.borderSubtle }]}>
        <Text numberOfLines={1} style={[styles.pathText, { color: tokens.colors.textSecondary }]}>
          {active.diff.oldPath !== undefined
            ? `${active.diff.oldPath} → ${active.diff.path}`
            : active.diff.path}
        </Text>
        <View style={styles.statsRow}>
          {addedCount > 0 ? (
            <Text style={[styles.statText, { color: tokens.colors.success }]}>+{addedCount}</Text>
          ) : null}
          {removedCount > 0 ? (
            <Text style={[styles.statText, { color: tokens.colors.danger }]}>-{removedCount}</Text>
          ) : null}
        </View>
      </View>

      <ScrollView
        style={[styles.patchScroll, { backgroundColor: tokens.colors.bgCode }]}
        contentContainerStyle={styles.patchContent}
      >
        {patchLines.length === 0 ? (
          <Text style={[styles.patchLine, { color: tokens.colors.textMuted }]}>
            No renderable patch text provided by agent.
          </Text>
        ) : (
          patchLines.map((line, i) => {
            const isAdd = line.startsWith("+");
            const isDel = line.startsWith("-");
            const isHunk = line.startsWith("@@");
            const bg = isAdd
              ? "rgba(52, 211, 153, 0.11)"
              : isDel
                ? "rgba(248, 113, 113, 0.11)"
                : isHunk
                  ? tokens.colors.accentMuted
                  : "transparent";
            const fg = isAdd
              ? tokens.colors.success
              : isDel
                ? tokens.colors.danger
                : isHunk
                  ? tokens.colors.textSecondary
                  : tokens.colors.textPrimary;
            return (
              <View key={i} style={[styles.patchRow, { backgroundColor: bg }]}>
                <Text style={[styles.gutter, { color: tokens.colors.textMuted }]}>
                  {isHunk ? "···" : String(i + 1)}
                </Text>
                <Text selectable style={[styles.patchLine, { color: fg }]}>
                  {line.length > 0 ? line : " "}
                </Text>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

export function createDiffsPanel(): WorkbenchPanelDefinition {
  return {
    id: "diffs",
    title: "Diffs",
    icon: "±",
    render: (ctx) => <DiffsPanelView ctx={ctx} />,
  };
}
