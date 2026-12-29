import { Platform, StyleSheet } from "react-native";

export const appStyles = StyleSheet.create({
  root: {
    flex: 1,
    paddingTop: Platform.OS === "ios" ? 54 : 12,
    paddingBottom: Platform.OS === "ios" ? 18 : 6,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnText: {
    fontSize: 16,
    fontWeight: "600",
  },
  centerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 200,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  centerPillText: {
    fontSize: 13,
    fontWeight: "600",
  },
  topRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  body: {
    flex: 1,
  },
  homeScroll: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 56,
    paddingBottom: 24,
    justifyContent: "space-between",
    gap: 32,
  },
  heroBlock: {
    gap: 8,
  },
  dateKicker: {
    fontSize: 11.5,
    fontWeight: "600",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  greeting: {
    fontSize: 36,
    lineHeight: 42,
    fontWeight: "400",
    letterSpacing: -0.5,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  starterCard: {
    width: "48%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingVertical: 15,
  },
  actionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  starterTitle: {
    fontSize: 15,
    fontWeight: "500",
  },
  recentSection: {
    gap: 8,
  },
  recentHeading: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 1.0,
    textTransform: "uppercase",
  },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 13,
    borderWidth: 1,
  },
  recentTitle: {
    fontSize: 14.5,
    fontWeight: "500",
    flex: 1,
  },
  recentArrow: {
    fontSize: 14,
  },
  threadScroll: {
    paddingTop: 4,
    paddingBottom: 18,
  },
  gatesWrap: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
});
