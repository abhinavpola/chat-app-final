import { Modal, Pressable, Text, View } from "react-native";
import { createId } from "@chat/core/primitives";
import type { AttachmentItem } from "@chat/core/types";
import { pickDocumentAttachment, pickImageAttachment, triggerHaptic } from "./native-media.ts";
import type { FolioPalette } from "./theme.ts";
import { attachmentSheetStyles as s } from "./attachment-sheet.styles.ts";

export function AttachmentSheet(props: {
  readonly visible: boolean;
  readonly palette: FolioPalette;
  readonly onClose: () => void;
  readonly onAttach: (item: AttachmentItem) => void;
}) {
  const { visible, palette, onClose, onAttach } = props;

  const handleDoc = async () => {
    triggerHaptic("light");
    const picked = await pickDocumentAttachment();
    if (picked !== null) onAttach(picked);
    onClose();
  };

  const handlePhoto = async () => {
    triggerHaptic("light");
    const picked = await pickImageAttachment();
    if (picked !== null) onAttach(picked);
    onClose();
  };

  const handleSample = () => {
    triggerHaptic("success");
    onAttach({
      kind: "attachment",
      id: createId("att"),
      name: "Family-Health-Plan-2026.pdf",
      mimeType: "application/pdf",
      uri: "file:///Family-Health-Plan-2026.pdf",
      sizeBytes: 614_000,
    });
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable
          style={[s.sheet, { backgroundColor: palette.surface, borderTopColor: palette.hairline }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={[s.handle, { backgroundColor: palette.hairlineStrong }]} />
          <Text style={[s.heading, { color: palette.ink, fontFamily: palette.serifFont }]}>
            Attach
          </Text>

          <Pressable
            accessibilityRole="button"
            onPress={() => void handleDoc()}
            style={[
              s.optionRow,
              { backgroundColor: palette.canvas, borderColor: palette.hairline },
            ]}
          >
            <View style={[s.badge, { backgroundColor: palette.accentSoft }]}>
              <Text style={[s.badgeText, { color: palette.accent, fontFamily: palette.monoFont }]}>
                PDF
              </Text>
            </View>
            <Text style={[s.optionTitle, { color: palette.ink }]}>Document</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => void handlePhoto()}
            style={[
              s.optionRow,
              { backgroundColor: palette.canvas, borderColor: palette.hairline },
            ]}
          >
            <View style={[s.badge, { backgroundColor: palette.sageSoft }]}>
              <Text style={[s.badgeText, { color: palette.sage, fontFamily: palette.monoFont }]}>
                IMG
              </Text>
            </View>
            <Text style={[s.optionTitle, { color: palette.ink }]}>Photo Library</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={handleSample}
            style={[
              s.optionRow,
              { backgroundColor: palette.canvas, borderColor: palette.hairline },
            ]}
          >
            <View style={[s.badge, { backgroundColor: palette.amberSoft }]}>
              <Text style={[s.badgeText, { color: palette.amber, fontFamily: palette.monoFont }]}>
                DOC
              </Text>
            </View>
            <Text style={[s.optionTitle, { color: palette.ink }]}>Sample PDF</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
