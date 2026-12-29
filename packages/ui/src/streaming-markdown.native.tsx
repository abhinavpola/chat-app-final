import { Linking } from "react-native";
import { EnrichedMarkdownText, type MarkdownStyle } from "react-native-enriched-markdown";
import type { DesignTokens } from "@chat/core/tokens";
import type { StreamingMarkdownProps } from "./streaming-markdown.tsx";
import { MONO_FONT, SANS_FONT, useTheme } from "./theme-context.tsx";

function buildNativeMarkdownStyle(tokens: DesignTokens): MarkdownStyle {
  const isDark = tokens.mode === "dark";
  return {
    paragraph: {
      fontFamily: SANS_FONT,
      fontSize: tokens.font.sizeMd,
      lineHeight: tokens.font.lineHeightMd,
      color: tokens.colors.textPrimary,
      marginBottom: 10,
    },
    h1: {
      fontFamily: SANS_FONT,
      fontSize: 20,
      lineHeight: 27,
      fontWeight: "600",
      color: tokens.colors.textPrimary,
      marginTop: 12,
      marginBottom: 6,
    },
    h2: {
      fontFamily: SANS_FONT,
      fontSize: 17,
      lineHeight: 24,
      fontWeight: "600",
      color: tokens.colors.textPrimary,
      marginTop: 10,
      marginBottom: 6,
    },
    h3: {
      fontFamily: SANS_FONT,
      fontSize: 15,
      lineHeight: 22,
      fontWeight: "600",
      color: tokens.colors.textPrimary,
      marginTop: 8,
      marginBottom: 4,
    },
    blockquote: {
      fontFamily: SANS_FONT,
      fontSize: tokens.font.sizeMd,
      lineHeight: tokens.font.lineHeightMd,
      color: tokens.colors.textSecondary,
      borderColor: tokens.colors.borderStrong,
      borderWidth: 2,
      gapWidth: 12,
      marginBottom: 10,
    },
    list: {
      fontFamily: SANS_FONT,
      fontSize: tokens.font.sizeMd,
      lineHeight: tokens.font.lineHeightMd,
      color: tokens.colors.textPrimary,
      bulletColor: tokens.colors.textMuted,
      markerColor: tokens.colors.textMuted,
      gapWidth: 8,
      itemSpacing: 4,
      marginBottom: 10,
    },
    codeBlock: {
      fontFamily: MONO_FONT,
      fontSize: 12.5,
      lineHeight: 19,
      color: tokens.colors.textPrimary,
      backgroundColor: tokens.colors.bgCode,
      borderColor: tokens.colors.borderSubtle,
      borderWidth: 1,
      borderRadius: tokens.radius.md,
      padding: 12,
      marginBottom: 10,
      syntaxColors: {
        keyword: isDark ? "#C4B5FD" : "#6D28D9",
        string: isDark ? "#86EFAC" : "#15803D",
        number: isDark ? "#FCD34D" : "#B45309",
        comment: tokens.colors.textMuted,
      },
    },
    code: {
      fontFamily: MONO_FONT,
      fontSize: 12.5,
      color: tokens.colors.textPrimary,
      backgroundColor: tokens.colors.bgCode,
      borderColor: tokens.colors.borderSubtle,
    },
    table: {
      fontFamily: SANS_FONT,
      headerFontFamily: SANS_FONT,
      fontSize: 13,
      lineHeight: 19,
      color: tokens.colors.textPrimary,
      headerTextColor: tokens.colors.textPrimary,
      headerBackgroundColor: tokens.colors.bgSurface,
      rowEvenBackgroundColor: tokens.colors.bgApp,
      rowOddBackgroundColor: tokens.colors.bgCode,
      borderColor: tokens.colors.borderSubtle,
      borderWidth: 1,
      borderRadius: tokens.radius.sm,
      cellPaddingHorizontal: 10,
      cellPaddingVertical: 7,
      marginTop: 6,
      marginBottom: 12,
    },
    link: {
      color: tokens.colors.textPrimary,
      underline: true,
    },
  };
}

export function StreamingMarkdown({ text, streaming = false }: StreamingMarkdownProps) {
  const { tokens } = useTheme();
  const markdownStyle = buildNativeMarkdownStyle(tokens);

  return (
    <EnrichedMarkdownText
      markdown={text}
      flavor="github"
      markdownStyle={markdownStyle}
      selectable
      streamingAnimation={streaming}
      onLinkPress={(event) => {
        void Linking.openURL(event.url).catch(() => {});
      }}
    />
  );
}
