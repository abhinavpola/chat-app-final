import { StyleSheet } from "react-native";
import { SANS_FONT } from "@chat/ui/theme-context";

export const threadsSidebarStyles = StyleSheet.create({
  sidebar: { width: 252, borderRightWidth: StyleSheet.hairlineWidth, flexDirection: "column" },
  header: {
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 10,
  },
  brand: {
    fontFamily: SANS_FONT,
    fontSize: 13.5,
    fontWeight: "600",
    letterSpacing: -0.2,
    paddingHorizontal: 4,
  },
  newBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  newBtnText: { fontFamily: SANS_FONT, fontSize: 12.5, fontWeight: "500" },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 8, paddingBottom: 12, gap: 2 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  itemMain: { flex: 1, gap: 2 },
  itemTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 99 },
  itemTitle: { fontFamily: SANS_FONT, flex: 1, fontSize: 13, fontWeight: "500" },
  itemMeta: { fontFamily: SANS_FONT, fontSize: 11 },
  deleteText: { fontSize: 15, paddingHorizontal: 4 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerBtn: { fontFamily: SANS_FONT, fontSize: 12, fontWeight: "500" },
});
