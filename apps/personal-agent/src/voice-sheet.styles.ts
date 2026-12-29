import { StyleSheet } from "react-native";

export const voiceSheetStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(18, 15, 12, 0.56)",
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 36,
    gap: 18,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontSize: 24,
    fontWeight: "500",
  },
  closePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  closeText: {
    fontSize: 13,
    fontWeight: "500",
  },
  waveBox: {
    height: 92,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 16,
  },
  waveBar: {
    width: 4,
    borderRadius: 2,
  },
  transcriptInput: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    minHeight: 72,
    fontSize: 16,
    lineHeight: 23,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  ttsToggle: {
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  ttsLabel: {
    fontSize: 13,
    fontWeight: "500",
  },
  micActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  recordBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    borderWidth: 1,
  },
  sendBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 999,
  },
  sendBtnText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
