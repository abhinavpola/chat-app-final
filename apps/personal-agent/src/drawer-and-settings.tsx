import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useStoreSelector } from "@chat/react/store-hooks";
import { useThreadListController } from "@chat/react/thread-hooks";
import { HERMES_MODELS, type HermesRuntimeConfig } from "./hermes-adapter.ts";
import { signInWithCloudflareAccess, triggerHaptic } from "./native-media.ts";
import type { FolioPalette } from "./theme.ts";
import { drawerStyles as s } from "./drawer-and-settings.styles.ts";

export function ThreadsDrawer(props: {
  readonly visible: boolean;
  readonly palette: FolioPalette;
  readonly onClose: () => void;
  readonly onOpenSettings: () => void;
}) {
  const { visible, palette, onClose, onOpenSettings } = props;
  const { activeThreadId, selectThread, createThread } = useThreadListController();
  const threads = useStoreSelector((st) =>
    st.threadOrder
      .map((id) => st.threads[id])
      .filter((t): t is NonNullable<typeof t> => t !== undefined)
      .map((t) => ({ id: t.id, title: t.title, isRunning: t.run.status !== "idle" })),
  );
  const [query, setQuery] = useState("");

  const filtered = threads.filter(
    (t) => query.trim().length === 0 || t.title.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View
          style={[
            s.drawer,
            { backgroundColor: palette.canvas, borderRightColor: palette.hairline },
          ]}
        >
          <View style={s.brandRow}>
            <Text style={[s.brandTitle, { color: palette.ink, fontFamily: palette.serifFont }]}>
              Folio
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic("light");
                createThread("hermes-sonnet", "anthropic/claude-sonnet-4", "New Folio");
                onClose();
              }}
              style={[s.newBtn, { backgroundColor: palette.accent }]}
            >
              <Text style={[s.newBtnText, { color: palette.accentInk }]}>+ New</Text>
            </Pressable>
          </View>

          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search…"
            placeholderTextColor={palette.inkMuted}
            style={[
              s.searchInput,
              {
                backgroundColor: palette.surface,
                borderColor: palette.hairline,
                color: palette.ink,
              },
            ]}
          />

          <ScrollView style={s.threadList} showsVerticalScrollIndicator={false}>
            {filtered.map((t) => {
              const active = t.id === activeThreadId;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => {
                    triggerHaptic("light");
                    selectThread(t.id);
                    onClose();
                  }}
                  style={[
                    s.threadRow,
                    { backgroundColor: active ? palette.surfaceSubtle : "transparent" },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[s.threadTitle, { color: active ? palette.accent : palette.ink }]}
                  >
                    {t.title}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={[s.podFooter, { borderTopColor: palette.hairline }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onClose();
                onOpenSettings();
              }}
              style={[
                s.settingsBtn,
                { backgroundColor: palette.surface, borderColor: palette.hairline },
              ]}
            >
              <Text style={[s.settingsBtnText, { color: palette.ink }]}>Settings</Text>
            </Pressable>
          </View>
        </View>
        <Pressable style={s.dismissZone} onPress={onClose} />
      </View>
    </Modal>
  );
}

export function SettingsSheet(props: {
  readonly visible: boolean;
  readonly palette: FolioPalette;
  readonly config: HermesRuntimeConfig;
  readonly activeAdapterId: string;
  readonly onSelectAdapter: (adapterId: string, modelId: string) => void;
  readonly onUpdateConfig: (next: HermesRuntimeConfig) => void;
  readonly onClose: () => void;
}) {
  const { visible, palette, config, activeAdapterId, onSelectAdapter, onUpdateConfig, onClose } =
    props;
  const [gateway, setGateway] = useState(config.gatewayUrl);
  const signedIn = config.accessJwt !== null && config.accessJwt.length > 0;

  const handleAuth = async () => {
    triggerHaptic("medium");
    if (signedIn) {
      onUpdateConfig({ ...config, gatewayUrl: gateway.trim(), accessJwt: null });
      return;
    }
    const target = gateway.trim();
    if (target.length === 0) return;
    const token = await signInWithCloudflareAccess(target);
    onUpdateConfig({ ...config, gatewayUrl: target, accessJwt: token });
    if (token !== null) onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.sheetBackdrop} onPress={onClose}>
        <Pressable
          style={[s.sheet, { backgroundColor: palette.surface, borderTopColor: palette.hairline }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={[s.handle, { backgroundColor: palette.hairlineStrong }]} />
          <Text style={[s.sheetTitle, { color: palette.ink, fontFamily: palette.serifFont }]}>
            Hermes
          </Text>

          <View style={s.modelList}>
            <Text style={[s.fieldLabel, { color: palette.inkMuted }]}>MODEL</Text>
            {HERMES_MODELS.map((m) => {
              const selected = activeAdapterId === m.id;
              return (
                <Pressable
                  key={m.id}
                  onPress={() => {
                    triggerHaptic("light");
                    onSelectAdapter(m.id, m.defaultModelId);
                  }}
                  style={[
                    s.modelRow,
                    {
                      backgroundColor: selected ? palette.surfaceSubtle : palette.canvas,
                      borderColor: selected ? palette.accent : palette.hairline,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 14, fontWeight: "600", color: palette.ink }}>
                    {m.name}
                  </Text>
                  {selected && (
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        color: palette.accent,
                      }}
                    >
                      Active
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>

          <View>
            <Text style={[s.fieldLabel, { color: palette.inkMuted }]}>GATEWAY</Text>
            <TextInput
              value={gateway}
              onChangeText={setGateway}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="https://agent.yourdomain.com"
              placeholderTextColor={palette.inkMuted}
              onEndEditing={() => onUpdateConfig({ ...config, gatewayUrl: gateway.trim() })}
              style={[
                s.fieldInput,
                {
                  backgroundColor: palette.canvas,
                  borderColor: palette.hairline,
                  color: palette.ink,
                  fontFamily: palette.monoFont,
                },
              ]}
            />
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => void handleAuth()}
            style={[
              s.saveBtn,
              {
                backgroundColor: signedIn ? palette.surfaceSubtle : palette.accent,
              },
            ]}
          >
            <Text style={[s.saveBtnText, { color: signedIn ? palette.ink : palette.accentInk }]}>
              {signedIn ? "Sign out" : "Sign in with Cloudflare Access"}
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
