import { useEffect, useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import type { HostBridge } from "@chat/core/contracts";
import { useTheme } from "@chat/ui/theme-context";
import { settingsModalStyles as styles } from "./settings-modal.styles.ts";

export const SECRET_OPENROUTER_KEY = "openrouter_api_key";
export const SECRET_OPENAI_KEY = "openai_api_key";
export const STORAGE_ACP_COMMAND = "acp_stdio_command";

export function SettingsModal({
  visible,
  host,
  onClose,
}: {
  readonly visible: boolean;
  readonly host: HostBridge;
  readonly onClose: () => void;
}) {
  const { tokens } = useTheme();
  const [openRouterKey, setOpenRouterKey] = useState("");
  const [openAiKey, setOpenAiKey] = useState("");
  const [acpCommand, setAcpCommand] = useState("npx @agentclientprotocol/claude-agent-acp");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    void (async () => {
      setOpenRouterKey((await host.secrets.getSecret(SECRET_OPENROUTER_KEY)) ?? "");
      setOpenAiKey((await host.secrets.getSecret(SECRET_OPENAI_KEY)) ?? "");
      const savedCmd = await host.storage.getItem(STORAGE_ACP_COMMAND);
      if (savedCmd !== null && savedCmd.length > 0) {
        setAcpCommand(savedCmd);
      }
    })();
  }, [visible, host]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await host.secrets.setSecret(SECRET_OPENROUTER_KEY, openRouterKey.trim());
      await host.secrets.setSecret(SECRET_OPENAI_KEY, openAiKey.trim());
      await host.storage.setItem(STORAGE_ACP_COMMAND, acpCommand.trim());
      setSaving(false);
      onClose();
    } catch {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: tokens.colors.bgElevated,
              borderColor: tokens.colors.borderStrong,
              borderRadius: tokens.radius.lg,
            },
          ]}
        >
          <Text style={[styles.heading, { color: tokens.colors.textPrimary }]}>
            Providers &amp; ACP v2 Settings
          </Text>
          <Text style={[styles.sub, { color: tokens.colors.textMuted }]}>
            Host: {host.platform} · Browser surface: {host.browserSurface}
          </Text>

          <View style={styles.field}>
            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>
              OpenRouter API Key
            </Text>
            <TextInput
              value={openRouterKey}
              onChangeText={setOpenRouterKey}
              secureTextEntry
              placeholder="sk-or-..."
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgApp,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>
              OpenAI Responses API Key
            </Text>
            <TextInput
              value={openAiKey}
              onChangeText={setOpenAiKey}
              secureTextEntry
              placeholder="sk-..."
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgApp,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>
              Local ACP v2 Agent Command (Electron stdio)
            </Text>
            <TextInput
              value={acpCommand}
              onChangeText={setAcpCommand}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgApp,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            />
          </View>

          <View style={styles.actions}>
            <Pressable
              disabled={saving}
              onPress={onClose}
              style={({ pressed }) => [
                styles.btn,
                { borderColor: tokens.colors.borderStrong, opacity: pressed || saving ? 0.6 : 1 },
              ]}
            >
              <Text style={[styles.btnText, { color: tokens.colors.textSecondary }]}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={saving}
              onPress={() => void save()}
              style={({ pressed }) => [
                styles.btn,
                { backgroundColor: tokens.colors.accent, opacity: pressed || saving ? 0.72 : 1 },
              ]}
            >
              <Text style={[styles.btnText, { color: tokens.colors.accentFg }]}>
                {saving ? "Saving…" : "Save"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
