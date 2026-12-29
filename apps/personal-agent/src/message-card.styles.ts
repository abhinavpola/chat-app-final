import { StyleSheet } from "react-native";

export const messageCardStyles = StyleSheet.create({
  userWrap: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  userCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 3,
    paddingHorizontal: 15,
    paddingVertical: 12,
    gap: 8,
  },
  userText: {
    fontSize: 15.5,
    lineHeight: 22.5,
  },
  attachRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  attachChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
  },
  attachTag: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  attachName: {
    fontSize: 12,
    fontWeight: "500",
    maxWidth: 170,
  },
  attachSize: {
    fontSize: 11,
  },
  assistantWrap: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 16,
    gap: 10,
  },
  assistantMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  assistantLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  monogram: {
    width: 22,
    height: 22,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  monogramText: {
    fontSize: 12,
    fontWeight: "700",
  },
  assistantName: {
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.1,
  },
  reasoningPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4,
  },
  reasoningHeader: {
    fontSize: 12,
    fontWeight: "500",
  },
  reasoningBody: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
  },
  toolStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  toolDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  toolTitle: {
    fontSize: 12,
    flex: 1,
  },
  citationScroll: {
    marginHorizontal: -18,
    paddingHorizontal: 18,
  },
  citationRow: {
    flexDirection: "row",
    gap: 8,
    paddingRight: 20,
  },
  citationCard: {
    width: 196,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 3,
  },
  citationTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  citationNum: {
    fontSize: 10.5,
    fontWeight: "700",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
  },
  citationDomain: {
    fontSize: 11,
    flex: 1,
  },
  citationTitle: {
    fontSize: 12.5,
    fontWeight: "600",
    lineHeight: 17,
  },
  noticeBox: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noticeText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  actionChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  actionText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  editBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  editInput: {
    fontSize: 15,
    lineHeight: 21,
    minHeight: 44,
  },
  editActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },
  streamingBadge: {
    fontSize: 11,
    fontWeight: "600",
  },
});
