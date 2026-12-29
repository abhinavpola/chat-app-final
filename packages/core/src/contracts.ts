import type {
  GateId,
  GateResolution,
  ItemUpsert,
  MessageNode,
  PanelId,
  PanelPayload,
  PendingGate,
  RunId,
  RunStopReason,
  SessionUsage,
  ThreadId,
} from "./types.ts";

export type HostPlatform = "ios" | "android" | "web" | "electron" | "tauri";

export type BrowserSurfaceKind = "rn-webview" | "electron-wcv" | "tauri-webview" | "iframe";

export type SpawnedProcessStream = {
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  readonly exited: Promise<number>;
  kill(): void;
};

export type AcpSpawnOptions = {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
};

export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SecretsAdapter {
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string): Promise<void>;
  deleteSecret(key: string): Promise<void>;
}

export interface WindowControls {
  setTitle(title: string): void;
  openExternal(url: string): Promise<void>;
}

export type BrowserSurfaceBounds = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export interface NativeBrowserController {
  mount(url: string, bounds: BrowserSurfaceBounds): Promise<void>;
  setBounds(bounds: BrowserSurfaceBounds): void;
  navigate(url: string): Promise<void>;
  goBack(): void;
  goForward(): void;
  reload(): void;
  unmount(): void;
  onUrlChange?(listener: (url: string) => void): () => void;
}

export interface HostBridge {
  readonly platform: HostPlatform;
  readonly browserSurface: BrowserSurfaceKind;
  readonly storage: StorageAdapter;
  readonly secrets: SecretsAdapter;
  readonly window?: WindowControls;
  readonly nativeBrowser?: NativeBrowserController;
  readonly acp?: {
    spawn(
      command: string,
      args: readonly string[],
      options?: AcpSpawnOptions,
    ): Promise<SpawnedProcessStream>;
  };
}

export type AdapterEvent =
  | {
      readonly type: "item_upsert";
      readonly upsert: ItemUpsert;
      readonly externalMessageId?: string;
    }
  | {
      readonly type: "session_id";
      readonly externalSessionId: string;
    }
  | ({
      readonly type: "usage";
    } & Partial<SessionUsage>)
  | {
      readonly type: "gate_open";
      readonly gate: PendingGate;
    }
  | {
      readonly type: "gate_cancelled";
      readonly gateId: GateId;
    }
  | {
      readonly type: "panel_open";
      readonly panelId: PanelId;
      readonly payload?: PanelPayload;
    }
  | {
      readonly type: "complete";
      readonly stopReason: RunStopReason;
    }
  | {
      readonly type: "error";
      readonly message: string;
    };

export type AdapterRunRequest = {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly modelId: string;
  readonly externalSessionId: string | null;
  readonly messages: readonly MessageNode[];
  readonly signal: AbortSignal;
  readonly systemPrompt?: string;
};

export interface ChatAdapter {
  readonly id: string;
  readonly name: string;
  readonly kind: "llm" | "acp";
  run(request: AdapterRunRequest): AsyncIterable<AdapterEvent>;
  answerGate?(threadId: ThreadId, gateId: GateId, resolution: GateResolution): Promise<void>;
  dispose?(): Promise<void> | void;
}

export type PanelContext = {
  readonly threadId: ThreadId | null;
  readonly payload: PanelPayload | null;
  readonly host: HostBridge;
  readonly close: () => void;
};

export type PanelDefinition<TRendered = unknown> = {
  readonly id: PanelId;
  readonly title: string;
  readonly icon: string;
  readonly render: (ctx: PanelContext) => TRendered;
};

export class PanelRegistry<TRendered = unknown> {
  private readonly panels = new Map<PanelId, PanelDefinition<TRendered>>();

  register(panel: PanelDefinition<TRendered>): this {
    this.panels.set(panel.id, panel);
    return this;
  }

  unregister(panelId: PanelId): boolean {
    return this.panels.delete(panelId);
  }

  get(panelId: PanelId): PanelDefinition<TRendered> | undefined {
    return this.panels.get(panelId);
  }

  list(): readonly PanelDefinition<TRendered>[] {
    return Array.from(this.panels.values());
  }
}

export type WorkbenchConfig<TRendered = unknown> = {
  readonly adapters: readonly ChatAdapter[];
  readonly defaultAdapterId: string;
  readonly defaultModelId: string;
  readonly panels: readonly PanelDefinition<TRendered>[];
  readonly features?: {
    readonly messageQueue?: boolean;
    readonly branching?: boolean;
    readonly sideChat?: boolean;
    readonly rightPanel?: boolean;
  };
};
