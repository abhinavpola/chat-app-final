import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Linking, Platform, Pressable, Text, TextInput, View } from "react-native";
import type { PanelContext } from "@chat/core/contracts";
import { useTheme } from "@chat/ui/theme-context";
import { browserPanelStyles as styles } from "./browser-panel.styles.ts";
import type { WorkbenchPanelDefinition } from "./panel-registry.ts";

function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  if (trimmed.length === 0) return "https://example.com";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function BrowserPanelView({ ctx }: { readonly ctx: PanelContext }) {
  const { tokens } = useTheme();
  const initialUrl =
    typeof ctx.payload?.["url"] === "string" ? ctx.payload["url"] : "https://example.com";
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [activeUrl, setActiveUrl] = useState(initialUrl);
  const hostBoxRef = useRef<ComponentRef<typeof View> | null>(null);
  const initialMountUrlRef = useRef(initialUrl);
  const nativeBrowser = ctx.host.nativeBrowser;

  useEffect(() => {
    if (typeof ctx.payload?.["url"] === "string" && ctx.payload["url"] !== activeUrl) {
      setUrlInput(ctx.payload["url"]);
      setActiveUrl(ctx.payload["url"]);
    }
  }, [ctx.payload, activeUrl]);

  // On Electron (or future Tauri), sync the native <WebContentsView> bounds to this container
  useEffect(() => {
    if (nativeBrowser === undefined) return;
    let mounted = true;

    const measureAndSync = (initial: boolean) => {
      if (!mounted) return;
      const node = hostBoxRef.current as unknown as {
        getBoundingClientRect?: () => { left: number; top: number; width: number; height: number };
      } | null;
      if (node?.getBoundingClientRect === undefined) return;
      const rect = node.getBoundingClientRect();
      const bounds = {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.max(0, Math.round(rect.width)),
        height: Math.max(0, Math.round(rect.height)),
      };
      if (initial) {
        void nativeBrowser.mount(initialMountUrlRef.current, bounds);
      } else {
        nativeBrowser.setBounds(bounds);
      }
    };

    const timer = setTimeout(() => measureAndSync(true), 20);
    const onResize = () => measureAndSync(false);
    if (typeof window !== "undefined") {
      window.addEventListener("resize", onResize);
    }
    const unsubUrl = nativeBrowser.onUrlChange?.((newUrl) => {
      setUrlInput(newUrl);
      setActiveUrl(newUrl);
    });

    return () => {
      mounted = false;
      clearTimeout(timer);
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", onResize);
      }
      unsubUrl?.();
      nativeBrowser.unmount();
    };
  }, [nativeBrowser]);

  const navigate = () => {
    const next = normalizeUrl(urlInput);
    setUrlInput(next);
    setActiveUrl(next);
    if (nativeBrowser !== undefined) {
      void nativeBrowser.navigate(next);
    }
  };

  return (
    <View style={styles.root}>
      <View
        style={[
          styles.toolbar,
          {
            backgroundColor: tokens.colors.bgSidebar,
            borderBottomColor: tokens.colors.borderSubtle,
          },
        ]}
      >
        {nativeBrowser !== undefined ? (
          <>
            <Pressable onPress={() => nativeBrowser.goBack()} hitSlop={6}>
              <Text style={[styles.navBtn, { color: tokens.colors.textSecondary }]}>←</Text>
            </Pressable>
            <Pressable onPress={() => nativeBrowser.goForward()} hitSlop={6}>
              <Text style={[styles.navBtn, { color: tokens.colors.textSecondary }]}>→</Text>
            </Pressable>
            <Pressable onPress={() => nativeBrowser.reload()} hitSlop={6}>
              <Text style={[styles.navBtn, { color: tokens.colors.textSecondary }]}>↻</Text>
            </Pressable>
          </>
        ) : null}

        <TextInput
          value={urlInput}
          onChangeText={setUrlInput}
          onSubmitEditing={navigate}
          autoCapitalize="none"
          autoCorrect={false}
          style={[
            styles.urlInput,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              color: tokens.colors.textPrimary,
            },
          ]}
        />

        <Pressable
          onPress={navigate}
          style={[styles.goBtn, { backgroundColor: tokens.colors.bgSurfaceHover }]}
        >
          <Text style={[styles.goText, { color: tokens.colors.textPrimary }]}>Go</Text>
        </Pressable>
      </View>

      <View ref={hostBoxRef} style={styles.surface}>
        {nativeBrowser !== undefined ? (
          <View style={styles.nativePlaceholder}>
            <Text style={[styles.placeholderText, { color: tokens.colors.textMuted }]}>
              Native Chromium WebContentsView active ({activeUrl})
            </Text>
          </View>
        ) : Platform.OS === "web" ? (
          <iframe
            src={activeUrl}
            title="Workbench Browser"
            style={{ width: "100%", height: "100%", border: "none", backgroundColor: "#ffffff" }}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          />
        ) : (
          <View style={styles.nativePlaceholder}>
            <Text style={[styles.placeholderText, { color: tokens.colors.textSecondary }]}>
              {activeUrl}
            </Text>
            <Pressable
              onPress={() => {
                void Linking.openURL(activeUrl).catch(() => {});
              }}
              style={[styles.goBtn, { backgroundColor: tokens.colors.accent }]}
            >
              <Text style={[styles.goText, { color: tokens.colors.accentFg }]}>
                Open in Browser
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

export function createBrowserPanel(): WorkbenchPanelDefinition {
  return {
    id: "browser",
    title: "Browser",
    icon: "🌐",
    render: (ctx) => <BrowserPanelView ctx={ctx} />,
  };
}
