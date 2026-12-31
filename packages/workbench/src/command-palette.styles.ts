import { StyleSheet } from "react-native";
import { MONO_FONT, SANS_FONT } from "@chat/ui/theme-context";

export const commandPaletteStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-start",
    alignItems: "center",
    paddingTop: 88,
    paddingHorizontal: 16,
  },
  card: {
    width: "100%",
    maxWidth: 520,
    maxHeight: 440,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    height: 46,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  input: {
    flex: 1,
    fontFamily: SANS_FONT,
    fontSize: 14,
    paddingVertical: 0,
  },
  escBadge: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 5,
  },
  list: {
    maxHeight: 360,
  },
  listContent: {
    padding: 6,
    gap: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 7,
    gap: 10,
  },
  rowMain: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontFamily: SANS_FONT,
    fontSize: 13,
    fontWeight: "500",
  },
  rowGroup: {
    fontFamily: SANS_FONT,
    fontSize: 11,
  },
  shortcut: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 5,
  },
  empty: {
    fontFamily: SANS_FONT,
    fontSize: 12.5,
    textAlign: "center",
    paddingVertical: 24,
  },
});
