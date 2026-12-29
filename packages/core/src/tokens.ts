export type ThemeMode = "light" | "dark";

export type ColorTokens = {
  readonly bgApp: string;
  readonly bgSidebar: string;
  readonly bgSurface: string;
  readonly bgSurfaceHover: string;
  readonly bgElevated: string;
  readonly bgUserBubble: string;
  readonly bgCode: string;
  readonly borderSubtle: string;
  readonly borderStrong: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly accentMuted: string;
  readonly accentFg: string;
  readonly success: string;
  readonly warning: string;
  readonly danger: string;
};

export type DesignTokens = {
  readonly mode: ThemeMode;
  readonly colors: ColorTokens;
  readonly space: {
    readonly xxs: 2;
    readonly xs: 4;
    readonly sm: 8;
    readonly md: 12;
    readonly lg: 16;
    readonly xl: 24;
    readonly xxl: 32;
  };
  readonly radius: {
    readonly sm: 8;
    readonly md: 12;
    readonly lg: 18;
    readonly pill: 999;
  };
  readonly font: {
    readonly sans: string;
    readonly sizeXs: number;
    readonly sizeSm: number;
    readonly sizeMd: number;
    readonly sizeLg: number;
    readonly lineHeightSm: number;
    readonly lineHeightMd: number;
    readonly lineHeightLg: number;
  };
};

const DEFAULT_SANS = '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';

const SHARED_METRICS = {
  space: { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const,
  radius: { sm: 8, md: 12, lg: 18, pill: 999 } as const,
  font: {
    sans: DEFAULT_SANS,
    sizeXs: 11,
    sizeSm: 13,
    sizeMd: 14.5,
    sizeLg: 17,
    lineHeightSm: 18,
    lineHeightMd: 23,
    lineHeightLg: 25,
  },
};

export const darkTokens: DesignTokens = {
  mode: "dark",
  colors: {
    bgApp: "#0F0F12",
    bgSidebar: "#09090B",
    bgSurface: "#18181B",
    bgSurfaceHover: "#222226",
    bgElevated: "#1E1E22",
    bgUserBubble: "#222226",
    bgCode: "#0A0A0D",
    borderSubtle: "rgba(255, 255, 255, 0.08)",
    borderStrong: "rgba(255, 255, 255, 0.14)",
    textPrimary: "#ECECEF",
    textSecondary: "#A1A1AA",
    textMuted: "#71717A",
    accent: "#FAFAFA",
    accentMuted: "rgba(255, 255, 255, 0.09)",
    accentFg: "#09090B",
    success: "#34D399",
    warning: "#FBBF24",
    danger: "#F87171",
  },
  ...SHARED_METRICS,
};

export const lightTokens: DesignTokens = {
  mode: "light",
  colors: {
    bgApp: "#FFFFFF",
    bgSidebar: "#FAFAFA",
    bgSurface: "#F4F4F5",
    bgSurfaceHover: "#EBEBED",
    bgElevated: "#FFFFFF",
    bgUserBubble: "#F4F4F5",
    bgCode: "#F8F8FA",
    borderSubtle: "rgba(0, 0, 0, 0.08)",
    borderStrong: "rgba(0, 0, 0, 0.14)",
    textPrimary: "#18181B",
    textSecondary: "#52525B",
    textMuted: "#71717A",
    accent: "#18181B",
    accentMuted: "rgba(24, 24, 27, 0.07)",
    accentFg: "#FAFAFA",
    success: "#059669",
    warning: "#D97706",
    danger: "#DC2626",
  },
  ...SHARED_METRICS,
};
