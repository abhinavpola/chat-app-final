import { contextBridge, ipcRenderer } from "electron";
import type {
  AcpSpawnOptions,
  BrowserSurfaceBounds,
  HostBridge,
  SpawnedProcessStream,
} from "@chat/core/contracts";

const bridge: HostBridge = {
  platform: "electron",
  browserSurface: "electron-wcv",

  storage: {
    getItem: (key) => ipcRenderer.invoke("storage:get", key) as Promise<string | null>,
    setItem: (key, value) => ipcRenderer.invoke("storage:set", key, value) as Promise<void>,
    removeItem: (key) => ipcRenderer.invoke("storage:remove", key) as Promise<void>,
  },

  secrets: {
    getSecret: (key) => ipcRenderer.invoke("secrets:get", key) as Promise<string | null>,
    setSecret: (key, value) => ipcRenderer.invoke("secrets:set", key, value) as Promise<void>,
    deleteSecret: (key) => ipcRenderer.invoke("secrets:delete", key) as Promise<void>,
  },

  window: {
    setTitle: (title) => ipcRenderer.send("window:setTitle", title),
    openExternal: (url) => ipcRenderer.invoke("window:openExternal", url) as Promise<void>,
  },

  nativeBrowser: {
    mount: (url: string, bounds: BrowserSurfaceBounds) =>
      ipcRenderer.invoke("browser:mount", url, bounds) as Promise<void>,
    setBounds: (bounds: BrowserSurfaceBounds) => ipcRenderer.send("browser:bounds", bounds),
    navigate: (url: string) => ipcRenderer.invoke("browser:navigate", url) as Promise<void>,
    goBack: () => ipcRenderer.send("browser:back"),
    goForward: () => ipcRenderer.send("browser:forward"),
    reload: () => ipcRenderer.send("browser:reload"),
    unmount: () => ipcRenderer.send("browser:unmount"),
    onUrlChange: (listener: (url: string) => void) => {
      const handler = (_ev: unknown, url: string) => listener(url);
      ipcRenderer.on("browser:urlChanged", handler);
      return () => {
        ipcRenderer.removeListener("browser:urlChanged", handler);
      };
    },
  },

  acp: {
    async spawn(
      command: string,
      args: readonly string[],
      options?: AcpSpawnOptions,
    ): Promise<SpawnedProcessStream> {
      const id = (await ipcRenderer.invoke("acp:spawn", command, args, options)) as string;

      let resolveExit: ((code: number) => void) | null = null;
      const exited = new Promise<number>((resolve) => {
        resolveExit = resolve;
      });

      const readable = new ReadableStream<Uint8Array>({
        start(controller) {
          const onData = (_ev: unknown, chunk: Uint8Array) => {
            controller.enqueue(chunk);
          };
          const onExit = (_ev: unknown, code: number) => {
            ipcRenderer.removeListener(`acp:data:${id}`, onData);
            try {
              controller.close();
            } catch {
              // stream already closed
            }
            resolveExit?.(code);
          };
          ipcRenderer.on(`acp:data:${id}`, onData);
          ipcRenderer.once(`acp:exit:${id}`, onExit);
        },
        cancel() {
          ipcRenderer.send("acp:kill", id);
        },
      });

      const writable = new WritableStream<Uint8Array>({
        write(chunk) {
          ipcRenderer.send("acp:write", id, chunk);
        },
        close() {
          ipcRenderer.send("acp:kill", id);
        },
        abort() {
          ipcRenderer.send("acp:kill", id);
        },
      });

      return {
        readable,
        writable,
        exited,
        kill: () => ipcRenderer.send("acp:kill", id),
      };
    },
  },
};

contextBridge.exposeInMainWorld("__CHAT_HOST_BRIDGE__", bridge);
