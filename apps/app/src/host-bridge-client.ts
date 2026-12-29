import type { HostBridge } from "@chat/core/contracts";

declare global {
  interface Window {
    __CHAT_HOST_BRIDGE__?: HostBridge;
  }
}

const memoryFallback = new Map<string, string>();

function readBrowserStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

function writeBrowserStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memoryFallback.set(key, value);
  }
}

function removeBrowserStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    memoryFallback.delete(key);
  }
}

export function resolveHostBridge(): HostBridge {
  if (typeof window !== "undefined" && window.__CHAT_HOST_BRIDGE__ !== undefined) {
    return window.__CHAT_HOST_BRIDGE__;
  }

  return {
    platform: "web",
    browserSurface: "iframe",
    storage: {
      getItem: async (key) => readBrowserStorage(key),
      setItem: async (key, value) => writeBrowserStorage(key, value),
      removeItem: async (key) => removeBrowserStorage(key),
    },
    secrets: {
      getSecret: async (key) => readBrowserStorage(`secret:${key}`),
      setSecret: async (key, value) => writeBrowserStorage(`secret:${key}`, value),
      deleteSecret: async (key) => removeBrowserStorage(`secret:${key}`),
    },
  };
}
