import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  app,
  BrowserWindow,
  ipcMain,
  safeStorage,
  shell,
  WebContentsView,
  type WebContents,
} from "electron";
import type { AcpSpawnOptions, BrowserSurfaceBounds } from "@chat/core/contracts";
import { SidecarClient } from "@chat/host-sidecar/client";

const activeProcs = new Map<string, ChildProcessWithoutNullStreams>();
const sidecarSenders = new Map<string, WebContents>();
let sidecar: SidecarClient | null = null;
let procSeq = 0;
let mainWindow: BrowserWindow | null = null;
let browserView: WebContentsView | null = null;

function resolveSidecarBin(): string | null {
  const configured = process.env["CHAT_SIDECAR_BIN"];
  if (configured !== undefined && configured.length > 0 && existsSync(configured)) {
    return configured;
  }
  const bin = path.resolve(import.meta.dirname, "../../../build/bin/chat-sidecar");
  return existsSync(bin) ? bin : null;
}

function initSidecar(): void {
  const bin = resolveSidecarBin();
  if (bin === null) return;
  sidecar = new SidecarClient(bin, [`--data-dir=${app.getPath("userData")}`], {
    onAcpData(procId, chunk) {
      const sender = sidecarSenders.get(procId);
      if (sender !== undefined && !sender.isDestroyed()) {
        sender.send(`acp:data:${procId}`, chunk);
      }
    },
    onAcpExit(procId, code) {
      const sender = sidecarSenders.get(procId);
      sidecarSenders.delete(procId);
      if (sender !== undefined && !sender.isDestroyed()) {
        sender.send(`acp:exit:${procId}`, code);
      }
    },
  });
}

function dataFilePath(name: string): string {
  return path.join(app.getPath("userData"), `${name}.json`);
}

async function readJsonMap(name: string): Promise<Record<string, string>> {
  try {
    const raw = await readFile(dataFilePath(name), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
    return {};
  } catch {
    return {};
  }
}

async function writeJsonMap(name: string, data: Record<string, string>): Promise<void> {
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(dataFilePath(name), JSON.stringify(data, null, 2), "utf8");
}

function registerIpcHandlers(): void {
  ipcMain.handle("storage:get", async (_ev, key: string) => {
    if (sidecar !== null) return sidecar.storageGet(key);
    const map = await readJsonMap("storage");
    return map[key] ?? null;
  });

  ipcMain.handle("storage:set", async (_ev, key: string, value: string) => {
    if (sidecar !== null) {
      await sidecar.storageSet(key, value);
      return;
    }
    const map = await readJsonMap("storage");
    map[key] = value;
    await writeJsonMap("storage", map);
  });

  ipcMain.handle("storage:remove", async (_ev, key: string) => {
    if (sidecar !== null) {
      await sidecar.storageRemove(key);
      return;
    }
    const map = await readJsonMap("storage");
    delete map[key];
    await writeJsonMap("storage", map);
  });

  ipcMain.handle("secrets:get", async (_ev, key: string) => {
    const map = await readJsonMap("secrets");
    const encoded = map[key];
    if (encoded === undefined) return null;
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(encoded, "base64"));
    }
    return encoded;
  });

  ipcMain.handle("secrets:set", async (_ev, key: string, value: string) => {
    const map = await readJsonMap("secrets");
    map[key] = safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(value).toString("base64")
      : value;
    await writeJsonMap("secrets", map);
  });

  ipcMain.handle("secrets:delete", async (_ev, key: string) => {
    const map = await readJsonMap("secrets");
    delete map[key];
    await writeJsonMap("secrets", map);
  });

  ipcMain.on("window:setTitle", (_ev, title: string) => {
    mainWindow?.setTitle(title);
  });

  ipcMain.handle("window:openExternal", async (_ev, url: string) => {
    await shell.openExternal(url);
  });

  // Real ACP v2 stdio subprocess bridge (prefers compiled AOT sidecar when built)
  ipcMain.handle(
    "acp:spawn",
    async (ev, command: string, args: readonly string[], options?: AcpSpawnOptions) => {
      if (sidecar !== null) {
        const procId = await sidecar.acpSpawn(command, args, options);
        sidecarSenders.set(procId, ev.sender);
        return procId;
      }
      const id = `proc_${++procSeq}`;
      const child = spawn(command, [...args], {
        cwd: options?.cwd,
        env: options?.env !== undefined ? { ...process.env, ...options.env } : process.env,
        stdio: ["pipe", "pipe", "pipe"],
      });
      activeProcs.set(id, child);

      child.stdout.on("data", (chunk: Buffer) => {
        if (!ev.sender.isDestroyed()) {
          ev.sender.send(`acp:data:${id}`, new Uint8Array(chunk));
        }
      });

      const childEvents = child as unknown as EventEmitter;
      childEvents.on("exit", (code: number | null) => {
        activeProcs.delete(id);
        if (!ev.sender.isDestroyed()) {
          ev.sender.send(`acp:exit:${id}`, code ?? 0);
        }
      });

      childEvents.on("error", () => {
        activeProcs.delete(id);
        if (!ev.sender.isDestroyed()) {
          ev.sender.send(`acp:exit:${id}`, 1);
        }
      });

      return id;
    },
  );

  ipcMain.on("acp:write", (_ev, id: string, chunk: Uint8Array) => {
    if (sidecar !== null && sidecarSenders.has(id)) {
      void sidecar.acpWrite(id, chunk);
      return;
    }
    const child = activeProcs.get(id);
    if (child !== undefined && !child.stdin.destroyed) {
      child.stdin.write(Buffer.from(chunk));
    }
  });

  ipcMain.on("acp:kill", (_ev, id: string) => {
    if (sidecar !== null && sidecarSenders.has(id)) {
      sidecarSenders.delete(id);
      void sidecar.acpKill(id);
      return;
    }
    const child = activeProcs.get(id);
    if (child !== undefined) {
      child.kill();
      activeProcs.delete(id);
    }
  });

  // Real native Chromium WebContentsView for the right-side Browser panel
  ipcMain.handle("browser:mount", async (ev, url: string, bounds: BrowserSurfaceBounds) => {
    if (mainWindow === null) return;
    if (browserView === null) {
      browserView = new WebContentsView({
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      mainWindow.contentView.addChildView(browserView);
      browserView.webContents.on("did-navigate", (_e, navUrl) => {
        if (!ev.sender.isDestroyed()) {
          ev.sender.send("browser:urlChanged", navUrl);
        }
      });
    }
    browserView.setBounds(bounds);
    await browserView.webContents.loadURL(url);
  });

  ipcMain.on("browser:bounds", (_ev, bounds: BrowserSurfaceBounds) => {
    browserView?.setBounds(bounds);
  });

  ipcMain.handle("browser:navigate", async (_ev, url: string) => {
    await browserView?.webContents.loadURL(url);
  });

  ipcMain.on("browser:back", () => {
    if (browserView?.webContents.navigationHistory.canGoBack()) {
      browserView.webContents.navigationHistory.goBack();
    }
  });

  ipcMain.on("browser:forward", () => {
    if (browserView?.webContents.navigationHistory.canGoForward()) {
      browserView.webContents.navigationHistory.goForward();
    }
  });

  ipcMain.on("browser:reload", () => {
    browserView?.webContents.reload();
  });

  ipcMain.on("browser:unmount", () => {
    if (mainWindow !== null && browserView !== null) {
      mainWindow.contentView.removeChildView(browserView);
      browserView.webContents.close();
      browserView = null;
    }
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    title: "Chat Workbench",
    backgroundColor: "#0E0F12",
    webPreferences: {
      preload: path.join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env["CHAT_DEV_URL"];
  if (devUrl !== undefined && devUrl.length > 0) {
    void mainWindow.loadURL(devUrl);
  } else {
    const distHtml = path.resolve(import.meta.dirname, "../../../apps/app/dist/index.html");
    void mainWindow.loadFile(distHtml);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
    browserView = null;
  });
}

app.whenReady().then(() => {
  initSidecar();
  registerIpcHandlers();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("before-quit", () => {
  sidecar?.close();
  sidecar = null;
  sidecarSenders.clear();
  for (const [, child] of activeProcs) {
    child.kill();
  }
  activeProcs.clear();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
