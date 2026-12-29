import { Pressable, Text, View } from "react-native";
import type { BrowserSandboxState } from "./hermes-adapter.ts";
import { openBrowserTakeover, triggerHaptic } from "./native-media.ts";
import type { FolioPalette } from "./theme.ts";
import { browserSandboxStyles as s } from "./browser-sandbox-card.styles.ts";

export function BrowserSandboxCard(props: {
  readonly sandbox: BrowserSandboxState;
  readonly palette: FolioPalette;
  readonly onRevoke: () => void;
}) {
  const { sandbox, palette, onRevoke } = props;
  if (!sandbox.active) return null;

  return (
    <View
      style={[
        s.bar,
        {
          backgroundColor: palette.sageSoft,
          borderColor: palette.sage + "44",
        },
      ]}
    >
      <View style={s.left}>
        <View style={[s.liveDot, { backgroundColor: palette.sage }]} />
        <Text style={[s.title, { color: palette.ink }]}>Browser</Text>
        <Text style={[s.leaseText, { color: palette.sage, fontFamily: palette.monoFont }]}>
          {sandbox.leaseLabel}
        </Text>
      </View>

      <View style={s.actions}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerHaptic("medium");
            void openBrowserTakeover(sandbox.url);
          }}
          style={[s.primaryBtn, { backgroundColor: palette.sage }]}
        >
          <Text style={[s.primaryBtnText, { color: "#FFFFFF" }]}>Open</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerHaptic("light");
            onRevoke();
          }}
          style={[
            s.ghostBtn,
            { borderColor: palette.hairlineStrong, backgroundColor: palette.surface },
          ]}
        >
          <Text style={[s.ghostBtnText, { color: palette.inkSecondary }]}>End</Text>
        </Pressable>
      </View>
    </View>
  );
}
