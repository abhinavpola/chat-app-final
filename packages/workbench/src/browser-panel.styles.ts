import { StyleSheet } from "react-native";

export const browserPanelStyles = StyleSheet.create({
  root: { flex: 1 },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  navBtn: { fontSize: 14, paddingHorizontal: 4 },
  urlInput: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontSize: 12.5,
  },
  goBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  goText: { fontSize: 12, fontWeight: "600" },
  surface: { flex: 1 },
  nativePlaceholder: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
    gap: 10,
  },
  placeholderText: { fontSize: 12.5, textAlign: "center" },
});
