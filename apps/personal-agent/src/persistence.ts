import { deserializeAppState, serializeAppState } from "@chat/core/persistence";
import type { AppState } from "@chat/core/types";

const KEY_CF_JWT = "folio_cf_access_jwt";
const KEY_GATEWAY_URL = "folio_gateway_url";
const STATE_KEY = "app_state_v1";

export async function loadAccessJwt(): Promise<string | null> {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(KEY_CF_JWT) : null;
  } catch {
    return null;
  }
}

export async function saveAccessJwt(token: string | null): Promise<void> {
  try {
    if (typeof localStorage === "undefined") return;
    if (token === null || token.length === 0) localStorage.removeItem(KEY_CF_JWT);
    else localStorage.setItem(KEY_CF_JWT, token);
  } catch {
    // ignore storage errors
  }
}

export async function loadGatewayUrl(): Promise<string> {
  try {
    return (
      (typeof localStorage !== "undefined" ? localStorage.getItem(KEY_GATEWAY_URL) : null) ?? ""
    );
  } catch {
    return "";
  }
}

export async function saveGatewayUrl(url: string): Promise<void> {
  const trimmed = url.trim();
  try {
    if (typeof localStorage === "undefined") return;
    if (trimmed.length === 0) localStorage.removeItem(KEY_GATEWAY_URL);
    else localStorage.setItem(KEY_GATEWAY_URL, trimmed);
  } catch {
    // ignore storage errors
  }
}

export async function loadPersistedState(): Promise<AppState | null> {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STATE_KEY) : null;
    return raw !== null ? deserializeAppState(raw) : null;
  } catch {
    return null;
  }
}

export async function savePersistedState(state: AppState): Promise<void> {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STATE_KEY, serializeAppState(state));
    }
  } catch {
    // ignore storage errors
  }
}
