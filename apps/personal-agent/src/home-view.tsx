import { Pressable, ScrollView, Text, View } from "react-native";
import { triggerHaptic } from "./native-media.ts";
import type { FolioPalette } from "./theme.ts";
import { appStyles as s } from "./app.styles.ts";

const QUICK_ACTIONS = [
  {
    id: "research",
    label: "Research",
    accent: "sage" as const,
    prompt: "Compare direct flights from SFO to Kyoto in late November with sources",
  },
  {
    id: "voice",
    label: "Voice",
    accent: "accent" as const,
    prompt: "",
  },
  {
    id: "files",
    label: "Files",
    accent: "amber" as const,
    prompt: "",
  },
  {
    id: "browser",
    label: "Browser",
    accent: "sage" as const,
    prompt: "Start a 2-hour browser sandbox so I can sign into my airline account",
  },
] as const;

function formatGreeting(): { dateLabel: string; headline: string } {
  const now = new Date();
  const hour = now.getHours();
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateLabel = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  return { dateLabel, headline: `${part}.` };
}

export function FolioHomeView(props: {
  readonly palette: FolioPalette;
  readonly recentThreads: readonly { readonly id: string; readonly title: string }[];
  readonly onOpenVoice: () => void;
  readonly onOpenAttach: () => void;
  readonly onSubmitPrompt: (prompt: string) => void;
  readonly onSelectThread: (threadId: string) => void;
}) {
  const { palette, recentThreads, onOpenVoice, onOpenAttach, onSubmitPrompt, onSelectThread } =
    props;
  const { dateLabel, headline } = formatGreeting();

  return (
    <ScrollView contentContainerStyle={s.homeScroll} showsVerticalScrollIndicator={false}>
      <View style={s.heroBlock}>
        <Text style={[s.dateKicker, { color: palette.accent }]}>{dateLabel}</Text>
        <Text style={[s.greeting, { color: palette.ink, fontFamily: palette.serifFont }]}>
          {headline}
        </Text>
      </View>

      <View style={s.grid}>
        {QUICK_ACTIONS.map((item) => {
          const dotColor =
            item.accent === "sage"
              ? palette.sage
              : item.accent === "amber"
                ? palette.amber
                : palette.accent;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic("light");
                if (item.id === "voice") onOpenVoice();
                else if (item.id === "files") onOpenAttach();
                else onSubmitPrompt(item.prompt);
              }}
              style={[
                s.starterCard,
                { backgroundColor: palette.surface, borderColor: palette.hairline },
              ]}
            >
              <View style={[s.actionDot, { backgroundColor: dotColor }]} />
              <Text style={[s.starterTitle, { color: palette.ink }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {recentThreads.length > 0 && (
        <View style={s.recentSection}>
          <Text style={[s.recentHeading, { color: palette.inkMuted }]}>Recent</Text>
          {recentThreads.map((t) => (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic("light");
                onSelectThread(t.id);
              }}
              style={[
                s.recentRow,
                { backgroundColor: palette.surface, borderColor: palette.hairline },
              ]}
            >
              <Text numberOfLines={1} style={[s.recentTitle, { color: palette.ink }]}>
                {t.title}
              </Text>
              <Text style={[s.recentArrow, { color: palette.inkMuted }]}>→</Text>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
