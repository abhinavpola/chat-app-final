import { StyleSheet } from "react-native";

export const gateCardsStyles = StyleSheet.create({
  stack: {
    width: "100%",
    maxWidth: 780,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingBottom: 8,
    gap: 8,
  },
  card: { borderWidth: 1, padding: 14, gap: 8 },
  eyebrow: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.8 },
  title: { fontSize: 14, fontWeight: "600" },
  description: { fontSize: 13, lineHeight: 18 },
  link: { fontSize: 13, textDecorationLine: "underline" },
  formFields: { gap: 8 },
  fieldRow: { gap: 4 },
  fieldLabel: { fontSize: 12, fontWeight: "500" },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13.5,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 4,
  },
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
  btnText: { fontSize: 12.5, fontWeight: "600" },
});
