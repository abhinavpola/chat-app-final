import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, useWindowDimensions, View } from "react-native";
import type { HostBridge, PanelRegistry } from "@chat/core/contracts";
import type { SideChat, Thread, ThreadId } from "@chat/core/types";
import { Composer } from "@chat/ui/composer";
import { GateCards } from "@chat/ui/gate-cards";
import {
  type AdapterOption,
  useBackgroundRunsSummary,
  useRightPanelController,
} from "@chat/ui/primitives";
import { SideChatSheet } from "@chat/ui/side-chat-sheet";
import { shallowEqual, useChatStore, useStoreSelector } from "@chat/ui/store-hooks";
import { useTheme } from "@chat/ui/theme-context";
import { ThreadList } from "@chat/ui/thread-list";
import { CommandPalette, type PaletteAction } from "./command-palette.tsx";
import { ThreadsSidebar } from "./threads-sidebar.tsx";
import { workbenchShellStyles as styles } from "./workbench-shell.styles.ts";

const COMPACT_BREAKPOINT = 860;
const UNDO_TOAST_MS = 5000;

type DeletedThreadSnapshot = {
  readonly thread: Thread;
  readonly sideChats: readonly SideChat[];
  readonly index: number;
  readonly wasActive: boolean;
};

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
  const { tokens, mode, toggleMode } = useTheme();
  const { width } = useWindowDimensions();
  const isCompact = width < COMPACT_BREAKPOINT;

  const [sidebarOpen, setSidebarOpen] = useState(!isCompact);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<DeletedThreadSnapshot | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeThreadId = useStoreSelector((s) => s.activeThreadId);
  const threadHeader = useStoreSelector((s) => {
    const tid = s.activeThreadId;
    const t = tid !== null ? s.threads[tid] : undefined;
    if (t === undefined) return null;
    return {
      title: t.title,
      adapterId: t.adapterId,
      modelId: t.modelId,
      running: t.run.status !== "idle",
      usedTokens: t.usage.usedTokens,
      costUsd: t.usage.costUsd,
    };
  }, shallowEqual);
  const threadSummaries = useStoreSelector(
    (s) =>
      s.threadOrder
        .map((id) => {
          const t = s.threads[id];
          return t !== undefined ? { id, title: t.title } : null;
        })
        .filter((x): x is { id: ThreadId; title: string } => x !== null),
    (a, b) =>
      a.length === b.length && a.every((x, i) => x.id === b[i]!.id && x.title === b[i]!.title),
  );
  const { rightPanel, togglePanel } = useRightPanelController();
  const bgSummary = useBackgroundRunsSummary();

  const registeredPanels = panelRegistry.list();
  const activePanelDef =
    rightPanel.open && rightPanel.activePanelId !== null
      ? panelRegistry.get(rightPanel.activePanelId)
      : undefined;

  const handleDeleteThread = (threadId: ThreadId) => {
    const state = store.getState();
    const thread = state.threads[threadId];
    if (thread === undefined) return;
    const sideChats = thread.sideChatIds
      .map((scId) => state.sideChats[scId])
      .filter((sc): sc is SideChat => sc !== undefined);
    const index = state.threadOrder.indexOf(threadId);
    const wasActive = state.activeThreadId === threadId;

    store.dispatch({ type: "THREAD_DELETE", threadId });
    setUndoSnapshot({ thread, sideChats, index: index >= 0 ? index : 0, wasActive });
    if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      setUndoSnapshot(null);
      undoTimerRef.current = null;
    }, UNDO_TOAST_MS);
  };

  const handleUndoDelete = () => {
    if (undoSnapshot === null) return;
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    store.dispatch({
      type: "THREAD_RESTORE",
      thread: undoSnapshot.thread,
      sideChats: undoSnapshot.sideChats,
      index: undoSnapshot.index,
      select: undoSnapshot.wasActive,
    });
    setUndoSnapshot(null);
  };

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (key === "b") {
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
      } else if (key === "n" && !e.shiftKey) {
        e.preventDefault();
        onNewThread();
      } else if (key === "." && activeThreadId !== null) {
        const cur = store.getState().threads[activeThreadId];
        if (cur !== undefined && cur.run.status !== "idle") {
          e.preventDefault();
          store.dispatch({ type: "RUN_STOP", threadId: activeThreadId, now: Date.now() });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeThreadId, onNewThread, store]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    if (bgSummary.runningCount === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [bgSummary.runningCount]);

  const bgOtherRunning = bgSummary.runningThreadIds.filter((id) => id !== activeThreadId);
  const bgOtherGated = bgSummary.gatedThreadIds.filter((id) => id !== activeThreadId);
  const bgJumpTarget = bgOtherGated[0] ?? bgOtherRunning[0] ?? null;

  const paletteActions: PaletteAction[] = [
    { id: "new-thread", label: "New thread", group: "Actions", shortcut: "⌘N", run: onNewThread },
    {
      id: "toggle-sidebar",
      label: sidebarOpen ? "Hide sidebar" : "Show sidebar",
      group: "View",
      shortcut: "⌘B",
      run: () => setSidebarOpen((prev) => !prev),
    },
    {
      id: "toggle-theme",
      label: mode === "dark" ? "Switch to Light theme" : "Switch to Dark theme",
      group: "View",
      run: toggleMode,
    },
    ...(threadHeader?.running && activeThreadId !== null
      ? [
          {
            id: "stop-run",
            label: "Stop active generation",
            group: "Actions",
            shortcut: "⌘.",
            run: () =>
              store.dispatch({ type: "RUN_STOP", threadId: activeThreadId, now: Date.now() }),
          },
        ]
      : []),
    ...(onOpenSettings !== undefined
      ? [{ id: "open-settings", label: "Open Settings", group: "Actions", run: onOpenSettings }]
      : []),
    ...registeredPanels.map((panel) => ({
      id: `panel:${panel.id}`,
      label: `Toggle ${panel.title} panel`,
      group: "Panels",
      run: () => togglePanel(panel.id),
    })),
    ...(activeThreadId !== null
      ? adapters.map((adapter) => ({
          id: `adapter:${adapter.id}`,
          label: `Use ${adapter.name} (${adapter.defaultModelId})`,
          group: "Adapters",
          run: () =>
            store.dispatch({
              type: "THREAD_SET_MODEL",
              threadId: activeThreadId,
              adapterId: adapter.id,
              modelId: adapter.defaultModelId,
            }),
        }))
      : []),
    ...threadSummaries.map((t) => ({
      id: `thread:${t.id}`,
      label: t.title,
      group: "Switch Thread",
      run: () => store.dispatch({ type: "THREAD_SELECT", threadId: t.id }),
    })),
  ];

  return (
    <View style={[styles.shell, { backgroundColor: tokens.colors.bgApp }]}>
      {sidebarOpen ? (
        <ThreadsSidebar
          onNewThread={onNewThread}
          onDeleteThread={handleDeleteThread}
          onOpenSettings={onOpenSettings}
        />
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
              style={({ pressed }) => [styles.iconBtn, { opacity: pressed ? 0.55 : 1 }]}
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
            {bgJumpTarget !== null ? (
              <Pressable
                onPress={() => store.dispatch({ type: "THREAD_SELECT", threadId: bgJumpTarget })}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: tokens.colors.bgSurface,
                    borderColor:
                      bgOtherGated.length > 0 ? tokens.colors.warning : tokens.colors.accent,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor:
                        bgOtherGated.length > 0 ? tokens.colors.warning : tokens.colors.accent,
                    },
                  ]}
                />
                <Text style={[styles.chipText, { color: tokens.colors.textPrimary }]}>
                  {bgOtherGated.length > 0
                    ? `${bgOtherGated.length} approval`
                    : `${bgOtherRunning.length} running`}
                </Text>
              </Pressable>
            ) : null}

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

            <Pressable
              accessibilityLabel="Command palette"
              onPress={() => setPaletteOpen(true)}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: pressed ? tokens.colors.bgSurfaceHover : "transparent",
                  borderColor: tokens.colors.borderSubtle,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: tokens.colors.textMuted }]}>⌘K</Text>
            </Pressable>

            {registeredPanels.map((panel) => {
              const isOpen = rightPanel.open && rightPanel.activePanelId === panel.id;
              return (
                <Pressable
                  key={panel.id}
                  onPress={() => togglePanel(panel.id)}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor:
                        isOpen || pressed ? tokens.colors.bgSurfaceHover : "transparent",
                      borderColor: isOpen ? tokens.colors.borderStrong : tokens.colors.borderSubtle,
                      opacity: pressed ? 0.78 : 1,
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
              style={({ pressed }) => [
                styles.createBtn,
                { backgroundColor: tokens.colors.accent, opacity: pressed ? 0.78 : 1 },
              ]}
            >
              <Text style={[styles.createBtnText, { color: tokens.colors.accentFg }]}>
                New Thread
              </Text>
            </Pressable>
          </View>
        )}

        {undoSnapshot !== null ? (
          <View style={styles.toastWrap}>
            <View
              style={[
                styles.toast,
                {
                  backgroundColor: tokens.colors.bgElevated,
                  borderColor: tokens.colors.borderStrong,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[styles.toastText, { color: tokens.colors.textPrimary }]}
              >
                Deleted &ldquo;{undoSnapshot.thread.title}&rdquo;
              </Text>
              <Pressable
                onPress={handleUndoDelete}
                hitSlop={6}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <Text style={[styles.toastUndo, { color: tokens.colors.accent }]}>Undo</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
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
            <Pressable
              onPress={() => store.dispatch({ type: "PANEL_CLOSE" })}
              hitSlop={8}
              style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
            >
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

      <CommandPalette
        visible={paletteOpen}
        actions={paletteActions}
        onClose={() => setPaletteOpen(false)}
      />
    </View>
  );
}
