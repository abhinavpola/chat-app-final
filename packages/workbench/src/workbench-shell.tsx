import { useState, type ReactNode } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import type { HostBridge, PanelRegistry } from "@chat/core/contracts";
import { Composer } from "@chat/ui/composer";
import { GateCards } from "@chat/ui/gate-cards";
import { type AdapterOption, useRightPanelController } from "@chat/ui/primitives";
import { SideChatSheet } from "@chat/ui/side-chat-sheet";
import { shallowEqual, useChatStore, useStoreSelector } from "@chat/ui/store-hooks";
import { useTheme } from "@chat/ui/theme-context";
import { ThreadList } from "@chat/ui/thread-list";
import { ThreadsSidebar } from "./threads-sidebar.tsx";
import { workbenchShellStyles as styles } from "./workbench-shell.styles.ts";

const COMPACT_BREAKPOINT = 860;

export function WorkbenchShell({
  host,
  panelRegistry,
  adapters,
  onNewThread,
  onOpenSettings,
}: {
  readonly host: HostBridge;
  readonly panelRegistry: PanelRegistry<ReactNode>;
  readonly adapters: readonly AdapterOption[];
  readonly onNewThread: () => void;
  readonly onOpenSettings?: () => void;
}) {
  const store = useChatStore();
  const { tokens } = useTheme();
  const { width } = useWindowDimensions();
  const isCompact = width < COMPACT_BREAKPOINT;

  const [sidebarOpen, setSidebarOpen] = useState(!isCompact);

  const activeThreadId = useStoreSelector((s) => s.activeThreadId);
  const threadHeader = useStoreSelector((s) => {
    const tid = s.activeThreadId;
    const t = tid !== null ? s.threads[tid] : undefined;
    if (t === undefined) return null;
    return {
      title: t.title,
      adapterId: t.adapterId,
      modelId: t.modelId,
      usedTokens: t.usage.usedTokens,
      costUsd: t.usage.costUsd,
    };
  }, shallowEqual);
  const { rightPanel, togglePanel } = useRightPanelController();

  const registeredPanels = panelRegistry.list();
  const activePanelDef =
    rightPanel.open && rightPanel.activePanelId !== null
      ? panelRegistry.get(rightPanel.activePanelId)
      : undefined;

  return (
    <View style={[styles.shell, { backgroundColor: tokens.colors.bgApp }]}>
      {sidebarOpen ? (
        <ThreadsSidebar onNewThread={onNewThread} onOpenSettings={onOpenSettings} />
      ) : null}

      <View style={styles.center}>
        <View
          style={[
            styles.topBar,
            {
              backgroundColor: tokens.colors.bgApp,
              borderBottomColor: tokens.colors.borderSubtle,
            },
          ]}
        >
          <View style={styles.topBarLeft}>
            <Pressable
              onPress={() => setSidebarOpen((prev) => !prev)}
              hitSlop={8}
              style={styles.iconBtn}
            >
              <Text style={[styles.iconText, { color: tokens.colors.textSecondary }]}>☰</Text>
            </Pressable>

            <Text
              numberOfLines={1}
              style={[styles.threadTitle, { color: tokens.colors.textPrimary }]}
            >
              {threadHeader?.title ?? "No thread"}
            </Text>
          </View>

          <View style={styles.topBarRight}>
            {threadHeader?.usedTokens !== null && threadHeader?.usedTokens !== undefined ? (
              <Text style={[styles.usageText, { color: tokens.colors.textMuted }]}>
                {threadHeader.usedTokens.toLocaleString()} tok
                {threadHeader.costUsd !== null &&
                threadHeader.costUsd !== undefined &&
                threadHeader.costUsd > 0
                  ? ` · $${threadHeader.costUsd.toFixed(4)}`
                  : ""}
              </Text>
            ) : null}

            {registeredPanels.map((panel) => {
              const isOpen = rightPanel.open && rightPanel.activePanelId === panel.id;
              return (
                <Pressable
                  key={panel.id}
                  onPress={() => togglePanel(panel.id)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: isOpen ? tokens.colors.bgSurfaceHover : "transparent",
                      borderColor: isOpen ? tokens.colors.borderStrong : tokens.colors.borderSubtle,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: isOpen ? tokens.colors.textPrimary : tokens.colors.textSecondary },
                    ]}
                  >
                    {panel.title}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {activeThreadId !== null ? (
          <>
            <ThreadList threadId={activeThreadId} />
            <GateCards threadId={activeThreadId} />
            <Composer threadId={activeThreadId} adapters={adapters} />
            <SideChatSheet threadId={activeThreadId} />
          </>
        ) : (
          <View style={styles.noThread}>
            <Pressable
              onPress={onNewThread}
              style={[styles.createBtn, { backgroundColor: tokens.colors.accent }]}
            >
              <Text style={[styles.createBtnText, { color: tokens.colors.accentFg }]}>
                New Thread
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {activePanelDef !== undefined ? (
        <View
          style={[
            isCompact ? styles.rightPanelOverlay : styles.rightPanelDocked,
            {
              backgroundColor: tokens.colors.bgApp,
              borderLeftColor: tokens.colors.borderSubtle,
            },
          ]}
        >
          <View
            style={[
              styles.panelHeader,
              {
                backgroundColor: tokens.colors.bgSidebar,
                borderBottomColor: tokens.colors.borderSubtle,
              },
            ]}
          >
            <Text style={[styles.panelTitle, { color: tokens.colors.textPrimary }]}>
              {activePanelDef.title}
            </Text>
            <Pressable onPress={() => store.dispatch({ type: "PANEL_CLOSE" })} hitSlop={8}>
              <Text style={[styles.iconText, { color: tokens.colors.textSecondary }]}>✕</Text>
            </Pressable>
          </View>
          {activePanelDef.render({
            threadId: activeThreadId,
            payload: rightPanel.payload,
            host,
            close: () => store.dispatch({ type: "PANEL_CLOSE" }),
          })}
        </View>
      ) : null}
    </View>
  );
}
