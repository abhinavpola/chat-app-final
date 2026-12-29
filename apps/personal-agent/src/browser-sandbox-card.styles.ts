import { StyleSheet } from "react-native";

export const browserSandboxStyles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    gap: 10,
  },
  left: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  title: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  leaseText: {
    fontSize: 12,
    fontWeight: "500",
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  primaryBtn: {
    paddingVertical: 6,
    paddingHorizontal: 13,
    borderRadius: 9,
  },
  primaryBtnText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  ghostBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: 1,
  },
  ghostBtnText: {
    fontSize: 12.5,
    fontWeight: "500",
  },
});
