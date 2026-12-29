import { StyleSheet } from "react-native";
import { darkTokens } from "@chat/core/tokens";

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: darkTokens.colors.bgApp },
  label: { color: darkTokens.colors.textMuted, padding: 12, textAlign: "center" },
});
