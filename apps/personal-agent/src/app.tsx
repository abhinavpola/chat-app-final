import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  View,
} from "react-native";
import { getActivePath } from "@chat/core/dag";
import { createId } from "@chat/core/primitives";
import type { AttachmentItem } from "@chat/core/types";
import { ChatStoreProvider, useChatStore, useStoreSelector } from "@chat/react/store-hooks";
import { useThreadListController } from "@chat/react/thread-hooks";
import { GateCards } from "@chat/ui/gate-cards";
import { ThemeProvider, useTheme } from "@chat/ui/theme-context";
import { AttachmentSheet } from "./attachment-sheet.tsx";
import { BrowserSandboxCard } from "./browser-sandbox-card.tsx";
import { FolioComposerBar } from "./composer-bar.tsx";
import { SettingsSheet, ThreadsDrawer } from "./drawer-and-settings.tsx";
import {
  deriveBrowserUrl,
  HERMES_MODELS,
  type BrowserSandboxState,
  type HermesRuntimeConfig,
} from "./hermes-adapter.ts";
import { FolioHomeView } from "./home-view.tsx";
import { FolioMessageCard } from "./message-card.tsx";
import { speakText, triggerHaptic } from "./native-media.ts";
import {
  loadAccessJwt,
  loadGatewayUrl,
  loadPersistedState,
  saveAccessJwt,
  saveGatewayUrl,
  savePersistedState,
} from "./persistence";
import { createPersonalAgentRuntime } from "./seed-store.ts";
import { FOLIO_THEME_PAIR, getFolioPalette } from "./theme.ts";
import { VoiceSheet } from "./voice-sheet.tsx";
import { appStyles as s } from "./app.styles.ts";

function readInitialScreen(): string | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    return new URLSearchParams(window.location.search).get("screen");
  } catch {
    return null;
  }
}

function FolioWorkspace(props: {
  readonly config: HermesRuntimeConfig;
  readonly onUpdateConfig: (next: HermesRuntimeConfig) => void;
  readonly sandbox: BrowserSandboxState;
  readonly onRevokeSandbox: () => void;
  readonly initialOverlay: "drawer" | "voice" | "attach" | "settings" | null;
}) {
  const { config, onUpdateConfig, sandbox, onRevokeSandbox, initialOverlay } = props;
  const { mode: colorMode, toggleMode } = useTheme();
  const palette = getFolioPalette(colorMode);

  const store = useChatStore();
  const { selectThread, createThread } = useThreadListController();

  const activeThread = useStoreSelector((state) =>
    state.activeThreadId !== null ? (state.threads[state.activeThreadId] ?? null) : null,
  );
  const recentThreads = useStoreSelector((state) =>
    state.threadOrder
      .filter((id) => id !== state.activeThreadId)
      .map((id) => state.threads[id])
      .filter((t): t is NonNullable<typeof t> => t !== undefined)
      .slice(0, 2)
      .map((t) => ({ id: t.id, title: t.title })),
  );
  const path = useMemo(
    () => (activeThread !== null ? getActivePath(activeThread) : []),
    [activeThread],
  );

  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<readonly AttachmentItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(initialOverlay === "drawer");
  const [voiceOpen, setVoiceOpen] = useState(initialOverlay === "voice");
  const [attachOpen, setAttachOpen] = useState(initialOverlay === "attach");
  const [settingsOpen, setSettingsOpen] = useState(initialOverlay === "settings");
  const [kyotoSandboxDismissed, setKyotoSandboxDismissed] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const lastSpokenIdRef = useRef<string | null>(null);

  const lastNode = path.length > 0 ? path[path.length - 1] : undefined;
  useEffect(() => {
    if (!config.autoSpeakReplies || lastNode === undefined) return;
    if (lastNode.role !== "assistant" || lastNode.status !== "complete") return;
    if (lastSpokenIdRef.current === lastNode.id) return;
    lastSpokenIdRef.current = lastNode.id;
    const text = lastNode.itemOrder
      .map((id) => lastNode.items[id])
      .filter((it) => it?.kind === "text")
      .map((it) => (it?.kind === "text" ? it.text : ""))
      .join("\n");
    if (text.length > 0) speakText(text);
  }, [config.autoSpeakReplies, lastNode]);

  const submitMessage = (textOverride?: string) => {
    if (activeThread === null) return;
    const body = (textOverride ?? draft).trim();
    if (body.length === 0 && attachments.length === 0) return;
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId: activeThread.id,
      text: body.length > 0 ? body : "Review the attached file.",
      attachments: attachments.length > 0 ? attachments : undefined,
      userNodeId: createId("u"),
      assistantNodeId: createId("a"),
      runId: createId("r"),
      queueItemId: createId("q"),
      now: Date.now(),
    });
    if (textOverride === undefined) setDraft("");
    setAttachments([]);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  };

  const shortModelName =
    HERMES_MODELS.find((m) => m.id === activeThread?.adapterId)?.name ?? "Sonnet 4";
  const isEmpty = path.length === 0;
  const showKyotoSandbox = activeThread?.id === "t_kyoto" && !kyotoSandboxDismissed;
  const hasGates = activeThread !== null && Object.keys(activeThread.pendingGates).length > 0;

  return (
    <View style={[s.root, { backgroundColor: palette.canvas }]}>
      <StatusBar barStyle={colorMode === "dark" ? "light-content" : "dark-content"} />

      <View style={[s.topBar, { borderBottomColor: palette.hairline }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open threads"
          onPress={() => {
            triggerHaptic("light");
            setDrawerOpen(true);
          }}
          style={[s.iconBtn, { backgroundColor: palette.surface, borderColor: palette.hairline }]}
        >
          <Text style={[s.iconBtnText, { color: palette.ink }]}>≡</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerHaptic("light");
            setSettingsOpen(true);
          }}
          style={[
            s.centerPill,
            { backgroundColor: palette.surface, borderColor: palette.hairline },
          ]}
        >
          <View style={[s.statusDot, { backgroundColor: palette.sage }]} />
          <Text numberOfLines={1} style={[s.centerPillText, { color: palette.ink }]}>
            {shortModelName}
          </Text>
        </Pressable>

        <View style={s.topRight}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle theme"
            onPress={() => {
              triggerHaptic("light");
              toggleMode();
            }}
            style={[s.iconBtn, { backgroundColor: palette.surface, borderColor: palette.hairline }]}
          >
            <Text style={[s.iconBtnText, { color: palette.inkSecondary }]}>
              {colorMode === "dark" ? "☀" : "☾"}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New thread"
            onPress={() => {
              triggerHaptic("light");
              createThread("hermes-sonnet", "anthropic/claude-sonnet-4", "New Folio");
            }}
            style={[s.iconBtn, { backgroundColor: palette.surface, borderColor: palette.hairline }]}
          >
            <Text style={[s.iconBtnText, { color: palette.accent }]}>+</Text>
          </Pressable>
        </View>
      </View>

      <KeyboardAvoidingView style={s.body} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {isEmpty ? (
          <FolioHomeView
            palette={palette}
            recentThreads={recentThreads}
            onOpenVoice={() => setVoiceOpen(true)}
            onOpenAttach={() => setAttachOpen(true)}
            onSubmitPrompt={(prompt) => submitMessage(prompt)}
            onSelectThread={(threadId) => selectThread(threadId)}
          />
        ) : (
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={s.threadScroll}
            showsVerticalScrollIndicator={false}
          >
            {sandbox.active || showKyotoSandbox ? (
              <BrowserSandboxCard
                sandbox={
                  sandbox.active
                    ? sandbox
                    : {
                        active: true,
                        url: deriveBrowserUrl(config.gatewayUrl),
                        leaseLabel: "1h 54m",
                      }
                }
                palette={palette}
                onRevoke={() => {
                  onRevokeSandbox();
                  setKyotoSandboxDismissed(true);
                }}
              />
            ) : null}

            {activeThread !== null &&
              path.map((node) => (
                <FolioMessageCard
                  key={node.id}
                  threadId={activeThread.id}
                  node={node}
                  palette={palette}
                />
              ))}

            {hasGates && activeThread !== null && (
              <View style={s.gatesWrap}>
                <GateCards threadId={activeThread.id} />
              </View>
            )}
          </ScrollView>
        )}

        <FolioComposerBar
          palette={palette}
          text={draft}
          onChangeText={setDraft}
          attachments={attachments}
          onRemoveAttachment={(id) =>
            setAttachments((prev) => prev.filter((item) => item.id !== id))
          }
          queued={activeThread?.queue ?? []}
          onRemoveQueued={(id) => {
            if (activeThread !== null) {
              store.dispatch({
                type: "QUEUE_REMOVE",
                threadId: activeThread.id,
                queueItemId: id,
              });
            }
          }}
          isStreaming={activeThread !== null && activeThread.run.status !== "idle"}
          webSearchEnabled={config.webSearchEnabled}
          deepReasoningEnabled={config.deepReasoningEnabled}
          onToggleWebSearch={() =>
            onUpdateConfig({ ...config, webSearchEnabled: !config.webSearchEnabled })
          }
          onToggleDeepReasoning={() =>
            onUpdateConfig({ ...config, deepReasoningEnabled: !config.deepReasoningEnabled })
          }
          onOpenAttach={() => setAttachOpen(true)}
          onOpenVoice={() => setVoiceOpen(true)}
          onSubmit={() => submitMessage()}
          onStop={() => {
            if (activeThread !== null) {
              store.dispatch({ type: "RUN_STOP", threadId: activeThread.id, now: Date.now() });
            }
          }}
        />
      </KeyboardAvoidingView>

      <ThreadsDrawer
        visible={drawerOpen}
        palette={palette}
        onClose={() => setDrawerOpen(false)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <SettingsSheet
        visible={settingsOpen}
        palette={palette}
        config={config}
        activeAdapterId={activeThread?.adapterId ?? "hermes-sonnet"}
        onSelectAdapter={(adapterId, modelId) => {
          if (activeThread !== null) {
            store.dispatch({
              type: "THREAD_SET_MODEL",
              threadId: activeThread.id,
              adapterId,
              modelId,
            });
          }
        }}
        onUpdateConfig={onUpdateConfig}
        onClose={() => setSettingsOpen(false)}
      />

      <VoiceSheet
        visible={voiceOpen}
        palette={palette}
        gatewayUrl={config.gatewayUrl}
        accessJwt={config.accessJwt}
        autoSpeak={config.autoSpeakReplies}
        onToggleAutoSpeak={() =>
          onUpdateConfig({ ...config, autoSpeakReplies: !config.autoSpeakReplies })
        }
        onClose={() => setVoiceOpen(false)}
        onSubmitTranscript={(transcript) => submitMessage(transcript)}
      />

      <AttachmentSheet
        visible={attachOpen}
        palette={palette}
        onClose={() => setAttachOpen(false)}
        onAttach={(item) => setAttachments((prev) => [...prev, item])}
      />
    </View>
  );
}

const DEFAULT_HERMES_CONFIG: HermesRuntimeConfig = {
  gatewayUrl: "",
  accessJwt: null,
  webSearchEnabled: true,
  deepReasoningEnabled: false,
  autoSpeakReplies: false,
};

export function PersonalAgentApp() {
  const initialScreen = readInitialScreen();
  const [config, setConfig] = useState<HermesRuntimeConfig>(DEFAULT_HERMES_CONFIG);
  const [sandbox, setSandbox] = useState<BrowserSandboxState>({
    active: false,
    url: "https://browser.example.com",
    leaseLabel: "2h",
  });

  const [runtime, setRuntime] = useState(() =>
    createPersonalAgentRuntime(
      DEFAULT_HERMES_CONFIG,
      (next) => setSandbox(next),
      initialScreen === "chat" || initialScreen === "dark" ? "t_kyoto" : "t_home",
    ),
  );

  // Hydrate Keychain credentials & persisted SQLite state on mount.
  useEffect(() => {
    let active = true;
    void (async () => {
      const [jwt, gatewayUrl, savedState] = await Promise.all([
        loadAccessJwt(),
        loadGatewayUrl(),
        initialScreen === null ? loadPersistedState() : Promise.resolve(null),
      ]);
      if (!active) return;
      const hydratedConfig: HermesRuntimeConfig = {
        ...DEFAULT_HERMES_CONFIG,
        gatewayUrl,
        accessJwt: jwt,
      };
      if (savedState !== null && savedState.threadOrder.length > 0) {
        setConfig(hydratedConfig);
        setRuntime(
          createPersonalAgentRuntime(
            hydratedConfig,
            (next) => setSandbox(next),
            "t_home",
            savedState,
          ),
        );
      } else if (jwt !== null || gatewayUrl.length > 0) {
        setConfig(hydratedConfig);
        setRuntime((prev) => {
          prev.setConfig(hydratedConfig);
          return prev;
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [initialScreen]);

  // Debounced SQLite persistence on every committed store change.
  useEffect(() => {
    if (initialScreen !== null) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = runtime.store.subscribe((state) => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        void savePersistedState(state);
      }, 400);
    });
    return () => {
      unsub();
      if (timer !== null) clearTimeout(timer);
    };
  }, [initialScreen, runtime]);

  const handleUpdateConfig = (next: HermesRuntimeConfig) => {
    runtime.setConfig(next);
    setConfig(next);
    void saveGatewayUrl(next.gatewayUrl);
    void saveAccessJwt(next.accessJwt);
  };

  const initialOverlay =
    initialScreen === "drawer"
      ? "drawer"
      : initialScreen === "voice"
        ? "voice"
        : initialScreen === "attach"
          ? "attach"
          : initialScreen === "settings"
            ? "settings"
            : null;

  return (
    <ThemeProvider
      initialMode={initialScreen === "dark" ? "dark" : "light"}
      themes={FOLIO_THEME_PAIR}
    >
      <ChatStoreProvider store={runtime.store}>
        <FolioWorkspace
          config={config}
          onUpdateConfig={handleUpdateConfig}
          sandbox={sandbox}
          onRevokeSandbox={() => setSandbox((prev) => ({ ...prev, active: false }))}
          initialOverlay={initialOverlay}
        />
      </ChatStoreProvider>
    </ThemeProvider>
  );
}
