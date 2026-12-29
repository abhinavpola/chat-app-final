import { StyleSheet } from "react-native";

export const drawerStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: "rgba(18, 15, 12, 0.48)",
  },
  drawer: {
    width: "82%",
    maxWidth: 332,
    height: "100%",
    borderRightWidth: 1,
    paddingTop: 56,
    paddingBottom: 28,
    paddingHorizontal: 18,
    gap: 14,
  },
  dismissZone: {
    flex: 1,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brandTitle: {
    fontSize: 24,
    fontWeight: "500",
    letterSpacing: -0.3,
  },
  newBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  newBtnText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  searchInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.9,
    textTransform: "uppercase",
    marginTop: 4,
  },
  threadList: {
    flex: 1,
  },
  threadRow: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    marginBottom: 4,
    gap: 2,
  },
  threadTitle: {
    fontSize: 14.5,
    fontWeight: "500",
  },
  threadSub: {
    fontSize: 11.5,
  },
  podFooter: {
    borderTopWidth: 1,
    paddingTop: 14,
    gap: 10,
  },
  podRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  podDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  podText: {
    fontSize: 12.5,
    flex: 1,
  },
  settingsBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: "center",
  },
  settingsBtnText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(18, 15, 12, 0.54)",
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 34,
    gap: 14,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
  },
  sheetTitle: {
    fontSize: 22,
    fontWeight: "500",
  },
  modeRow: {
    flexDirection: "row",
    gap: 8,
  },
  modePill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  modeText: {
    fontSize: 13,
    fontWeight: "600",
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: "600",
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  fieldInput: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
  },
  modelList: {
    gap: 6,
  },
  modelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  saveBtn: {
    borderRadius: 13,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 4,
  },
  saveBtnText: {
    fontSize: 14.5,
    fontWeight: "600",
  },
});
