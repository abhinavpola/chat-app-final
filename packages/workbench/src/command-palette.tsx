import { useEffect, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useTheme } from "@chat/ui/theme-context";
import { commandPaletteStyles as styles } from "./command-palette.styles.ts";

export type PaletteAction = {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly shortcut?: string;
  readonly run: () => void;
};

const webInputReset =
  Platform.OS === "web" ? ({ outlineStyle: "none" } as unknown as object) : undefined;

export function CommandPalette({
  visible,
  actions,
  onClose,
}: {
  readonly visible: boolean;
  readonly actions: readonly PaletteAction[];
  readonly onClose: () => void;
}) {
  const { tokens } = useTheme();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (visible) {
      setQuery("");
      setSelectedIndex(0);
    }
  }, [visible]);

  const q = query.trim().toLowerCase();
  const filtered =
    q.length === 0
      ? actions
      : actions.filter(
          (a) => a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q),
        );

  const clampedIndex = filtered.length === 0 ? 0 : Math.min(selectedIndex, filtered.length - 1);

  const execute = (action: PaletteAction | undefined) => {
    if (action === undefined) return;
    onClose();
    action.run();
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={styles.backdrop}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.card,
            {
              backgroundColor: tokens.colors.bgElevated,
              borderColor: tokens.colors.borderStrong,
              borderRadius: tokens.radius.lg,
            },
          ]}
        >
          <View style={[styles.inputRow, { borderBottomColor: tokens.colors.borderSubtle }]}>
            <TextInput
              value={query}
              onChangeText={(next) => {
                setQuery(next);
                setSelectedIndex(0);
              }}
              autoFocus
              placeholder="Type a command or thread…"
              placeholderTextColor={tokens.colors.textMuted}
              onKeyPress={(e) => {
                if (Platform.OS !== "web") return;
                const nativeEv = e.nativeEvent as unknown as {
                  key?: string;
                  preventDefault?: () => void;
                };
                if (nativeEv.key === "ArrowDown") {
                  e.preventDefault?.();
                  nativeEv.preventDefault?.();
                  setSelectedIndex((prev) =>
                    filtered.length === 0 ? 0 : (prev + 1) % filtered.length,
                  );
                } else if (nativeEv.key === "ArrowUp") {
                  e.preventDefault?.();
                  nativeEv.preventDefault?.();
                  setSelectedIndex((prev) =>
                    filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length,
                  );
                } else if (nativeEv.key === "Enter") {
                  e.preventDefault?.();
                  nativeEv.preventDefault?.();
                  execute(filtered[clampedIndex]);
                } else if (nativeEv.key === "Escape") {
                  e.preventDefault?.();
                  nativeEv.preventDefault?.();
                  onClose();
                }
              }}
              style={[styles.input, { color: tokens.colors.textPrimary }, webInputReset]}
            />
            <Text
              style={[
                styles.escBadge,
                { color: tokens.colors.textMuted, borderColor: tokens.colors.borderSubtle },
              ]}
            >
              ESC
            </Text>
          </View>

          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
          >
            {filtered.length === 0 ? (
              <Text style={[styles.empty, { color: tokens.colors.textMuted }]}>
                No matching commands
              </Text>
            ) : (
              filtered.map((action, index) => {
                const highlighted = index === clampedIndex;
                return (
                  <Pressable
                    key={action.id}
                    onHoverIn={() => setSelectedIndex(index)}
                    onPress={() => execute(action)}
                    style={({ pressed }) => [
                      styles.row,
                      {
                        backgroundColor:
                          highlighted || pressed ? tokens.colors.bgSurfaceHover : "transparent",
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <View style={styles.rowMain}>
                      <Text
                        numberOfLines={1}
                        style={[styles.rowTitle, { color: tokens.colors.textPrimary }]}
                      >
                        {action.label}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[styles.rowGroup, { color: tokens.colors.textMuted }]}
                      >
                        {action.group}
                      </Text>
                    </View>
                    {action.shortcut !== undefined ? (
                      <Text
                        style={[
                          styles.shortcut,
                          {
                            color: tokens.colors.textSecondary,
                            borderColor: tokens.colors.borderSubtle,
                          },
                        ]}
                      >
                        {action.shortcut}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
