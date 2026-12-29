import { Linking, Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as Speech from "expo-speech";
import * as WebBrowser from "expo-web-browser";
import { createId } from "@chat/core/primitives";
import type { AttachmentItem } from "@chat/core/types";

export function triggerHaptic(kind: "light" | "medium" | "success" = "light"): void {
  if (Platform.OS === "web") return;
  if (kind === "success") {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  } else if (kind === "medium") {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  } else {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
}

export async function openBrowserTakeover(url: string): Promise<void> {
  try {
    if (Platform.OS === "web") {
      await Linking.openURL(url);
      return;
    }
    await WebBrowser.openBrowserAsync(url, {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
    });
  } catch {
    // ignore browser cancel
  }
}

export async function signInWithCloudflareAccess(gatewayUrl: string): Promise<string | null> {
  const origin = gatewayUrl.trim().replace(/\/+$/, "");
  if (origin.length === 0) return null;
  const authUrl = `${origin}/auth/mobile-callback`;
  const redirectUrl = "folio://auth";
  try {
    const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
    if (result.type !== "success" || typeof result.url !== "string") return null;
    const parsed = new URL(result.url);
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ""));
    return hashParams.get("token") ?? parsed.searchParams.get("token");
  } catch {
    return null;
  }
}

export async function transcribeAudioFile(
  gatewayUrl: string,
  jwt: string | null,
  audioUri: string,
): Promise<string | null> {
  const origin = gatewayUrl.trim().replace(/\/+$/, "");
  if (origin.length === 0) return null;
  try {
    const form = new FormData();
    form.append("file", {
      uri: audioUri,
      name: "voice.m4a",
      type: "audio/m4a",
    } as unknown as Blob);
    const headers: Record<string, string> = {};
    if (jwt !== null && jwt.length > 0) headers["Cf-Access-Jwt-Assertion"] = jwt;
    const res = await fetch(`${origin}/v1/audio/transcriptions`, {
      method: "POST",
      headers,
      body: form,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { text?: string };
    return typeof data.text === "string" && data.text.trim().length > 0 ? data.text.trim() : null;
  } catch {
    return null;
  }
}

export function speakText(text: string, onDone?: () => void): void {
  const clean = text
    .replace(/```[\s\S]*?```/g, "code snippet omitted")
    .replace(/[#*_`>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length === 0) {
    onDone?.();
    return;
  }
  if (Platform.OS === "web") {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean.slice(0, 600));
      u.rate = 1.02;
      u.onend = () => onDone?.();
      u.onerror = () => onDone?.();
      window.speechSynthesis.speak(u);
    } else {
      onDone?.();
    }
    return;
  }
  Speech.stop();
  Speech.speak(clean.slice(0, 1200), {
    rate: 1.0,
    onDone,
    onStopped: onDone,
    onError: onDone,
  });
}

export function stopSpeaking(): void {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    return;
  }
  Speech.stop();
}

export async function pickDocumentAttachment(): Promise<AttachmentItem | null> {
  try {
    const res = await DocumentPicker.getDocumentAsync({
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (res.canceled || res.assets.length === 0) return null;
    const asset = res.assets[0]!;
    return {
      kind: "attachment",
      id: createId("att"),
      name: asset.name,
      mimeType: asset.mimeType ?? "application/octet-stream",
      uri: asset.uri,
      sizeBytes: asset.size ?? null,
    };
  } catch {
    return null;
  }
}

export async function pickImageAttachment(): Promise<AttachmentItem | null> {
  try {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: false,
      quality: 0.85,
      base64: true,
    });
    if (res.canceled || res.assets.length === 0) return null;
    const asset = res.assets[0]!;
    const mime = asset.mimeType ?? "image/jpeg";
    const uri =
      asset.base64 !== undefined && asset.base64 !== null
        ? `data:${mime};base64,${asset.base64}`
        : asset.uri;
    return {
      kind: "attachment",
      id: createId("att"),
      name: asset.fileName ?? "photo.jpg",
      mimeType: mime,
      uri,
      sizeBytes: asset.fileSize ?? null,
    };
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
