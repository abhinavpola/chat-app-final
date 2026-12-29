import { useEffect, useEffectEvent } from "react";
import { Linking } from "react-native";
import type { PanelId, ThreadId } from "@chat/core/types";
import type { AdapterOption } from "./primitives.ts";
import { useChatStore } from "./store-hooks.tsx";

export type DeepLinkCommandHandlers = {
  readonly threadId: ThreadId;
  readonly adapters: readonly AdapterOption[];
  readonly onSubmitText: (text: string) => void;
  readonly onSelectAdapter: (adapter: AdapterOption) => void;
  readonly onSetSidebar: (open: boolean) => void;
  readonly onOpenPanel: (panelId: PanelId) => void;
  readonly onClosePanel: () => void;
};

function parseQueryParams(query: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of query.split("&")) {
    if (part.length === 0) continue;
    const eq = part.indexOf("=");
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    const rawVal = eq === -1 ? "" : part.slice(eq + 1);
    const decode = (s: string) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, " "));
      } catch {
        return s;
      }
    };
    out.set(decode(rawKey), decode(rawVal));
  }
  return out;
}

export function useDeepLinkCommands(handlers: DeepLinkCommandHandlers): void {
  const store = useChatStore();
  const apply = useEffectEvent((rawUrl: string | null | undefined) => {
    if (rawUrl === null || rawUrl === undefined || rawUrl.length === 0) return;
    const queryIndex = rawUrl.indexOf("?");
    if (queryIndex === -1) return;
    const params = parseQueryParams(rawUrl.slice(queryIndex + 1));

    const adapterId = params.get("adapter");
    if (adapterId !== undefined) {
      const match = handlers.adapters.find((a) => a.id === adapterId);
      if (match !== undefined) handlers.onSelectAdapter(match);
    }

    const sidebar = params.get("sidebar");
    if (sidebar === "open") handlers.onSetSidebar(true);
    if (sidebar === "close") handlers.onSetSidebar(false);

    const panel = params.get("panel");
    if (panel === "close") handlers.onClosePanel();
    else if (panel !== undefined && panel.length > 0) handlers.onOpenPanel(panel);

    const gate = params.get("gate");
    if (gate !== undefined) {
      const thread = store.getState().threads[handlers.threadId];
      const gateId = thread?.pendingGateOrder[0];
      if (gateId !== undefined) {
        store.dispatch({
          type: "GATE_RESOLVE",
          threadId: handlers.threadId,
          gateId,
          resolution: {
            kind: "permission",
            outcome: "selected",
            optionId: gate === "reject" ? "reject_once" : "allow_once",
          },
          now: Date.now(),
        });
      }
    }

    const prompt = params.get("prompt");
    if (prompt !== undefined && prompt.trim().length > 0) {
      handlers.onSubmitText(prompt);
    }
  });

  useEffect(() => {
    void Linking.getInitialURL()
      .then(apply)
      .catch(() => {});
    const sub = Linking.addEventListener("url", ({ url }) => apply(url));
    return () => sub.remove();
  }, []);
}
