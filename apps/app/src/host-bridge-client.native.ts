import { Platform } from "react-native";
import type { HostBridge } from "@chat/core/contracts";

const nativeMemoryStore = new Map<string, string>();

export function resolveHostBridge(): HostBridge {
  return {
    platform: Platform.OS === "ios" ? "ios" : "android",
    browserSurface: "rn-webview",
    storage: {
      getItem: async (key) => nativeMemoryStore.get(key) ?? null,
      setItem: async (key, value) => {
        nativeMemoryStore.set(key, value);
      },
      removeItem: async (key) => {
        nativeMemoryStore.delete(key);
      },
    },
    secrets: {
      getSecret: async (key) => nativeMemoryStore.get(`secret:${key}`) ?? null,
      setSecret: async (key, value) => {
        nativeMemoryStore.set(`secret:${key}`, value);
      },
      deleteSecret: async (key) => {
        nativeMemoryStore.delete(`secret:${key}`);
      },
    },
  };
}
