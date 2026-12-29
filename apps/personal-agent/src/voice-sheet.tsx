import { useEffect, useState } from "react";
import { Modal, Platform, Pressable, Text, TextInput, View } from "react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { transcribeAudioFile, triggerHaptic } from "./native-media.ts";
import type { FolioPalette } from "./theme.ts";
import { voiceSheetStyles as s } from "./voice-sheet.styles.ts";

const WAVE_WEIGHTS = [
  0.28, 0.48, 0.72, 0.94, 0.62, 0.88, 1.0, 0.76, 0.54, 0.84, 0.98, 0.68, 0.44, 0.82, 0.64, 0.42,
  0.3,
] as const;

export function VoiceSheet(props: {
  readonly visible: boolean;
  readonly palette: FolioPalette;
  readonly gatewayUrl: string;
  readonly accessJwt: string | null;
  readonly autoSpeak: boolean;
  readonly onToggleAutoSpeak: () => void;
  readonly onClose: () => void;
  readonly onSubmitTranscript: (transcript: string) => void;
}) {
  const {
    visible,
    palette,
    gatewayUrl,
    accessJwt,
    autoSpeak,
    onToggleAutoSpeak,
    onClose,
    onSubmitTranscript,
  } = props;

  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });

  const [listening, setListening] = useState(true);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState(0);
  const [transcript, setTranscript] = useState("");

  useEffect(() => {
    if (!visible) {
      if (recorder.isRecording) {
        void recorder.stop().catch(() => {});
      }
      return;
    }
    setListening(true);
    if (Platform.OS === "web") return;
    let active = true;
    void (async () => {
      const perm = await requestRecordingPermissionsAsync().catch(() => ({ granted: false }));
      if (!active || !perm.granted) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(() => {});
      await recorder.prepareToRecordAsync().catch(() => {});
      if (active) recorder.record();
    })();
    return () => {
      active = false;
      if (recorder.isRecording) void recorder.stop().catch(() => {});
    };
  }, [visible, recorder]);

  useEffect(() => {
    if (!visible || !listening) return;
    const timer = setInterval(() => setPhase((p) => (p + 1) % 12), 140);
    return () => clearInterval(timer);
  }, [visible, listening]);

  const handleToggleMic = async () => {
    triggerHaptic("medium");
    if (listening) {
      setListening(false);
      if (Platform.OS !== "web" && recorder.isRecording) {
        await recorder.stop().catch(() => {});
        const uri = recorder.uri;
        if (uri !== null && gatewayUrl.trim().length > 0) {
          setBusy(true);
          const text = await transcribeAudioFile(gatewayUrl, accessJwt, uri);
          setBusy(false);
          if (text !== null) setTranscript(text);
        }
      }
    } else {
      setListening(true);
      if (Platform.OS !== "web") {
        await recorder.prepareToRecordAsync().catch(() => {});
        recorder.record();
      }
    }
  };

  const handleSend = async () => {
    triggerHaptic("success");
    let finalText = transcript.trim();
    if (Platform.OS !== "web" && recorder.isRecording) {
      await recorder.stop().catch(() => {});
      const uri = recorder.uri;
      if (finalText.length === 0 && uri !== null && gatewayUrl.trim().length > 0) {
        setBusy(true);
        const transcribed = await transcribeAudioFile(gatewayUrl, accessJwt, uri);
        setBusy(false);
        if (transcribed !== null) finalText = transcribed;
      }
    }
    if (finalText.length > 0) {
      onSubmitTranscript(finalText);
      setTranscript("");
    }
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

          <View style={s.headerRow}>
            <Text style={[s.title, { color: palette.ink, fontFamily: palette.serifFont }]}>
              Voice
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={[s.closePill, { borderColor: palette.hairline }]}
            >
              <Text style={[s.closeText, { color: palette.inkSecondary }]}>Close</Text>
            </Pressable>
          </View>

          <View
            style={[s.waveBox, { backgroundColor: palette.canvas, borderColor: palette.hairline }]}
          >
            {WAVE_WEIGHTS.map((weight, idx) => {
              const wave = listening ? 0.45 + 0.55 * Math.abs(Math.sin((phase + idx) * 0.65)) : 0.2;
              const height = Math.max(8, Math.round(58 * weight * wave));
              return (
                <View
                  key={idx}
                  style={[
                    s.waveBar,
                    {
                      height,
                      backgroundColor: idx % 3 === 0 ? palette.accent : palette.sage,
                      opacity: listening ? 0.92 : 0.35,
                    },
                  ]}
                />
              );
            })}
          </View>

          <TextInput
            value={transcript}
            onChangeText={setTranscript}
            multiline
            placeholder={busy ? "Transcribing…" : "Listening…"}
            placeholderTextColor={palette.inkMuted}
            style={[
              s.transcriptInput,
              {
                backgroundColor: palette.surfaceSubtle,
                borderColor: palette.hairline,
                color: palette.ink,
              },
            ]}
          />

          <View style={s.footerRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic("light");
                onToggleAutoSpeak();
              }}
              style={[
                s.ttsToggle,
                {
                  backgroundColor: autoSpeak ? palette.sageSoft : palette.canvas,
                  borderColor: autoSpeak ? palette.sage : palette.hairline,
                },
              ]}
            >
              <Text
                style={[s.ttsLabel, { color: autoSpeak ? palette.sage : palette.inkSecondary }]}
              >
                Auto-speak
              </Text>
            </Pressable>

            <View style={s.micActionRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleToggleMic()}
                style={[
                  s.recordBtn,
                  {
                    backgroundColor: listening ? palette.accentSoft : palette.canvas,
                    borderColor: listening ? palette.accent : palette.hairline,
                  },
                ]}
              >
                <Text style={[s.ttsLabel, { color: listening ? palette.accent : palette.ink }]}>
                  {listening ? "Pause" : "Record"}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => void handleSend()}
                style={[s.sendBtn, { backgroundColor: palette.accent }]}
              >
                <Text style={[s.sendBtnText, { color: palette.accentInk }]}>Send</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
