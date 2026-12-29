import { Platform } from "react-native";
import { darkTokens, lightTokens, type DesignTokens } from "@chat/core/tokens";

export type FolioColorMode = "light" | "dark";

export type FolioPalette = {
  readonly mode: FolioColorMode;
  readonly canvas: string;
  readonly surface: string;
  readonly surfaceSubtle: string;
  readonly surfaceUser: string;
  readonly hairline: string;
  readonly hairlineStrong: string;
  readonly ink: string;
  readonly inkSecondary: string;
  readonly inkMuted: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly accentInk: string;
  readonly sage: string;
  readonly sageSoft: string;
  readonly amber: string;
  readonly amberSoft: string;
  readonly danger: string;
  readonly serifFont: string;
  readonly sansFont: string;
  readonly monoFont: string;
};

const SERIF = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
});

const SANS = Platform.select({
  ios: "System",
  android: "sans-serif",
  default: "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif",
});

const MONO = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "'SF Mono', Menlo, Monaco, Consolas, monospace",
});

export const FOLIO_LIGHT: FolioPalette = {
  mode: "light",
  canvas: "#FAF7F1",
  surface: "#FFFFFF",
  surfaceSubtle: "#F2ECE1",
  surfaceUser: "#F0EAE0",
  hairline: "#E5DDD0",
  hairlineStrong: "#D5CAB8",
  ink: "#1E1A16",
  inkSecondary: "#4B443C",
  inkMuted: "#7E756A",
  accent: "#B85636",
  accentSoft: "#F6E7E0",
  accentInk: "#FFFFFF",
  sage: "#2B6A58",
  sageSoft: "#E4F0EC",
  amber: "#A8701E",
  amberSoft: "#F8EEDB",
  danger: "#B63A32",
  serifFont: SERIF,
  sansFont: SANS,
  monoFont: MONO,
};

export const FOLIO_DARK: FolioPalette = {
  mode: "dark",
  canvas: "#151210",
  surface: "#1E1A16",
  surfaceSubtle: "#27221D",
  surfaceUser: "#24201B",
  hairline: "#312B24",
  hairlineStrong: "#433B31",
  ink: "#F4EFE6",
  inkSecondary: "#CCC3B6",
  inkMuted: "#92897D",
  accent: "#DA7956",
  accentSoft: "#33221B",
  accentInk: "#151210",
  sage: "#56A58E",
  sageSoft: "#1B2E28",
  amber: "#DAA04A",
  amberSoft: "#302617",
  danger: "#E0635A",
  serifFont: SERIF,
  sansFont: SANS,
  monoFont: MONO,
};

export function getFolioPalette(mode: FolioColorMode): FolioPalette {
  return mode === "dark" ? FOLIO_DARK : FOLIO_LIGHT;
}

export function toCoreThemeTokens(palette: FolioPalette): DesignTokens {
  const base = palette.mode === "dark" ? darkTokens : lightTokens;
  return {
    ...base,
    mode: palette.mode,
    colors: {
      ...base.colors,
      bgApp: palette.canvas,
      bgSidebar: palette.canvas,
      bgSurface: palette.surfaceSubtle,
      bgSurfaceHover: palette.surfaceUser,
      bgElevated: palette.surface,
      bgUserBubble: palette.surfaceUser,
      bgCode: palette.surfaceSubtle,
      borderSubtle: palette.hairline,
      borderStrong: palette.hairlineStrong,
      textPrimary: palette.ink,
      textSecondary: palette.inkSecondary,
      textMuted: palette.inkMuted,
      accent: palette.accent,
      accentMuted: palette.accentSoft,
      accentFg: palette.accentInk,
      success: palette.sage,
      warning: palette.amber,
      danger: palette.danger,
    },
    font: {
      ...base.font,
      sans: palette.sansFont,
    },
  };
}

export const FOLIO_THEME_PAIR = {
  light: toCoreThemeTokens(FOLIO_LIGHT),
  dark: toCoreThemeTokens(FOLIO_DARK),
} as const;
