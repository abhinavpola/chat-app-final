export const PIERRE_WORDS_THEME_CSS = `
.chat-md [data-markdown='root'] {
  font-family: var(--chat-md-font-family, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif);
  font-size: var(--chat-md-font-size, 14.5px);
  line-height: var(--chat-md-line-height, 24px);
  letter-spacing: -0.006em;
  color: var(--chat-md-fg);
  overflow-wrap: anywhere;
}
.chat-md [data-markdown='root'] :where(p, ul, ol, blockquote, table, [data-markdown='code-block']) {
  margin-block: 0.78em;
}
.chat-md [data-markdown='root'] > :first-child {
  margin-top: 0;
}
.chat-md [data-markdown='root'] > :last-child {
  margin-bottom: 0;
}
.chat-md [data-markdown='root'] :is(h1, h2, h3, h4) {
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.02em;
  margin-block: 1.1em 0.45em;
  color: var(--chat-md-fg);
}
.chat-md [data-markdown='h1'] { font-size: 1.35em; }
.chat-md [data-markdown='h2'] { font-size: 1.18em; }
.chat-md [data-markdown='h3'] { font-size: 1.05em; }
.chat-md [data-markdown='blockquote'] {
  border-inline-start: 2px solid var(--chat-md-border-strong);
  padding-inline-start: 0.9em;
  color: var(--chat-md-fg-secondary);
  opacity: 1;
}
.chat-md [data-markdown='code'] {
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.86em;
  background: var(--chat-md-code-bg);
  border: 1px solid var(--chat-md-border);
  padding: 0.12em 0.38em;
  border-radius: 5px;
}
.chat-md [data-markdown='code-block'] {
  background: var(--chat-md-code-bg);
  border: 1px solid var(--chat-md-border);
  border-radius: 12px;
  overflow: hidden;
}
.chat-md [data-markdown='code-header'] {
  background: var(--chat-md-surface);
  border-bottom: 1px solid var(--chat-md-border);
  padding: 0.48rem 0.9rem;
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  color: var(--chat-md-fg-muted);
  align-items: center;
}
.chat-md [data-markdown='code-header'] button {
  background: transparent;
  border: none;
  color: var(--chat-md-fg-secondary);
  font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif;
  font-size: 11.5px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 6px;
}
.chat-md [data-markdown='code-header'] button:hover:not(:disabled) {
  color: var(--chat-md-fg);
  background: var(--chat-md-hover);
}
.chat-md [data-markdown='code-block'] pre {
  margin: 0;
  border: none !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  overflow-x: auto;
  padding: 0.88rem 0.95rem;
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.62;
  background: var(--chat-md-code-bg) !important;
}
.chat-md [data-markdown='code-block'] [data-markdown='code'] {
  background: transparent;
  border: none;
  padding: 0;
}
.chat-md [data-markdown='table'] {
  display: block;
  width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  font-size: 13px;
  border-radius: 8px;
}
.chat-md [data-markdown='root'] :is(th, td) {
  border: 1px solid var(--chat-md-border);
  padding: 0.45em 0.75em;
  overflow-wrap: normal;
  word-break: normal;
}
.chat-md [data-markdown='th'] {
  background: var(--chat-md-surface);
  color: var(--chat-md-fg);
  font-weight: 600;
  white-space: nowrap;
}
.chat-md [data-markdown='a'] {
  color: var(--chat-md-fg);
  text-decoration: underline;
  text-underline-offset: 3px;
}
`;
