import { createContext, useContext, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { darkTokens, lightTokens, type DesignTokens, type ThemeMode } from "@chat/core/tokens";

export const SANS_FONT = Platform.select({
  ios: "System",
  android: "sans-serif",
  default: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif',
});

export const MONO_FONT = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
});

export type ThemeContextValue = {
  readonly mode: ThemeMode;
  readonly tokens: DesignTokens;
  readonly setMode: (mode: ThemeMode) => void;
  readonly toggleMode: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export type ThemePair = Readonly<Record<ThemeMode, DesignTokens>>;

export function ThemeProvider({
  initialMode = "dark",
  themes,
  children,
}: {
  readonly initialMode?: ThemeMode;
  readonly themes?: ThemePair;
  readonly children: ReactNode;
}) {
  const [mode, setMode] = useState<ThemeMode>(initialMode);
  const resolvedDark = themes?.dark ?? darkTokens;
  const resolvedLight = themes?.light ?? lightTokens;
  const tokens = mode === "dark" ? resolvedDark : resolvedLight;

  const value: ThemeContextValue = {
    mode,
    tokens,
    setMode,
    toggleMode: () => setMode((prev) => (prev === "dark" ? "light" : "dark")),
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx === null) {
    return {
      mode: "dark",
      tokens: darkTokens,
      setMode: () => {},
      toggleMode: () => {},
    };
  }
  return ctx;
}
