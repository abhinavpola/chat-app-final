import { StyleSheet } from "react-native";
import { SANS_FONT } from "./theme-context.tsx";

export const messageRowStyles = StyleSheet.create({
  row: { width: "100%", paddingVertical: 12, paddingHorizontal: 20 },
  rowUser: { alignItems: "flex-end" },
  rowAssistant: { alignItems: "flex-start" },
  messageColumn: { width: "100%", maxWidth: 720 },
  messageColumnUser: { alignItems: "flex-end" },
  bubble: { maxWidth: 720 },
  userBubble: {
    maxWidth: "82%",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  assistantColumn: { width: "100%" },
  itemsStack: { gap: 12 },
  statusHint: { fontFamily: SANS_FONT, fontSize: 12.5 },
  actionBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginTop: 7,
    paddingHorizontal: 2,
  },
  actionBarRight: { justifyContent: "flex-end" },
  branchPicker: { flexDirection: "row", alignItems: "center", gap: 6 },
  actionText: { fontFamily: SANS_FONT, fontSize: 11.5, fontWeight: "500" },
  editBox: { gap: 8, minWidth: 280 },
  editInput: {
    fontFamily: SANS_FONT,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    padding: 10,
    fontSize: 14,
    lineHeight: 20,
    minHeight: 56,
  },
  editActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  smallBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
  smallBtnText: { fontFamily: SANS_FONT, fontSize: 12, fontWeight: "600" },
});
