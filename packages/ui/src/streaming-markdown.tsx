import "@pierre/words/styles.css";
import type { CSSProperties } from "react";
import { createHighlightsPlugin } from "@pierre/words/highlights";
import { Markdown } from "@pierre/words/react";
import { pierreDark, pierreLight } from "@pierre/highlights/themes";
import { PIERRE_WORDS_THEME_CSS } from "./streaming-markdown.styles.ts";
import { useTheme } from "./theme-context.tsx";

const DARK_PLUGINS = {
  code: createHighlightsPlugin({ theme: pierreDark }),
};

const LIGHT_PLUGINS = {
  code: createHighlightsPlugin({ theme: pierreLight }),
};

const CODE_CONTROLS = { code: { copy: true, download: false } } as const;

let themeStyleInjected = false;

function ensureThemeStylesheet(): void {
  if (themeStyleInjected || typeof document === "undefined") return;
  themeStyleInjected = true;
  if (document.getElementById("chat-pierre-words-theme") !== null) return;
  const style = document.createElement("style");
  style.id = "chat-pierre-words-theme";
  style.textContent = PIERRE_WORDS_THEME_CSS;
  document.head.appendChild(style);
}

export type StreamingMarkdownProps = {
  readonly text: string;
  readonly streaming?: boolean;
};

export function StreamingMarkdown({ text, streaming = false }: StreamingMarkdownProps) {
  const { mode, tokens } = useTheme();
  ensureThemeStylesheet();

  const cssVars = {
    "--chat-md-fg": tokens.colors.textPrimary,
    "--chat-md-fg-secondary": tokens.colors.textSecondary,
    "--chat-md-fg-muted": tokens.colors.textMuted,
    "--chat-md-surface": tokens.colors.bgSurface,
    "--chat-md-hover": tokens.colors.bgSurfaceHover,
    "--chat-md-code-bg": tokens.colors.bgCode,
    "--chat-md-border": tokens.colors.borderSubtle,
    "--chat-md-border-strong": tokens.colors.borderStrong,
    "--chat-md-font-family": tokens.font.sans,
    "--chat-md-font-size": `${tokens.font.sizeMd}px`,
    "--chat-md-line-height": `${tokens.font.lineHeightMd}px`,
  } as CSSProperties;

  return (
    <div className="chat-md" style={cssVars}>
      <Markdown
        mode="streaming"
        isAnimating={streaming}
        parseIncompleteMarkdown
        math
        controls={CODE_CONTROLS}
        lineNumbers={false}
        plugins={mode === "dark" ? DARK_PLUGINS : LIGHT_PLUGINS}
      >
        {text}
      </Markdown>
    </div>
  );
}
