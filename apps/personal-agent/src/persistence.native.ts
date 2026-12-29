import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import { deserializeAppState, serializeAppState } from "@chat/core/persistence";
import type { AppState } from "@chat/core/types";

const KEY_CF_JWT = "folio_cf_access_jwt";
const KEY_GATEWAY_URL = "folio_gateway_url";
const STATE_KEY = "app_state_v1";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (dbPromise === null) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("folio.db");
      await db.execAsync(
        "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);",
      );
      return db;
    })();
  }
  return dbPromise;
}

export async function loadAccessJwt(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KEY_CF_JWT);
  } catch {
    return null;
  }
}

export async function saveAccessJwt(token: string | null): Promise<void> {
  try {
    if (token === null || token.length === 0) {
      await SecureStore.deleteItemAsync(KEY_CF_JWT);
    } else {
      await SecureStore.setItemAsync(KEY_CF_JWT, token, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    }
  } catch {
    // ignore keychain errors
  }
}

export async function loadGatewayUrl(): Promise<string> {
  try {
    return (await SecureStore.getItemAsync(KEY_GATEWAY_URL)) ?? "";
  } catch {
    return "";
  }
}

export async function saveGatewayUrl(url: string): Promise<void> {
  const trimmed = url.trim();
  try {
    if (trimmed.length === 0) {
      await SecureStore.deleteItemAsync(KEY_GATEWAY_URL);
    } else {
      await SecureStore.setItemAsync(KEY_GATEWAY_URL, trimmed);
    }
  } catch {
    // ignore keychain errors
  }
}

export async function loadPersistedState(): Promise<AppState | null> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ v: string }>("SELECT v FROM kv WHERE k = ?;", [STATE_KEY]);
    return row?.v !== undefined ? deserializeAppState(row.v) : null;
  } catch {
    return null;
  }
}

export async function savePersistedState(state: AppState): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?);", [
      STATE_KEY,
      serializeAppState(state),
    ]);
  } catch {
    // ignore sqlite errors
  }
}
