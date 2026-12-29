import {
  createHttpStream,
  type HttpStreamOptions,
} from "@agentclientprotocol/sdk/experimental/http-client";
import {
  ndJsonStream,
  type AgentApp,
  type Stream,
} from "@agentclientprotocol/sdk/experimental/v2/unstable";
import {
  createWebSocketStream,
  type WebSocketStreamOptions,
} from "@agentclientprotocol/sdk/experimental/ws-client";
import type { AcpSpawnOptions, HostBridge, SpawnedProcessStream } from "@chat/core/contracts";

export type AcpTransportConfig =
  | {
      readonly kind: "stdio";
      readonly command: string;
      readonly args?: readonly string[];
      readonly spawnOptions?: AcpSpawnOptions;
      readonly host: HostBridge;
    }
  | {
      readonly kind: "ws";
      readonly url: string;
      readonly options?: WebSocketStreamOptions;
    }
  | {
      readonly kind: "http";
      readonly url: string;
      readonly options?: HttpStreamOptions;
    }
  | {
      readonly kind: "in-process";
      readonly agentApp: AgentApp;
    };

export type OpenedAcpTransport = {
  readonly target: Stream | AgentApp;
  readonly close: () => void;
};

export async function openAcpTransport(config: AcpTransportConfig): Promise<OpenedAcpTransport> {
  switch (config.kind) {
    case "in-process":
      return {
        target: config.agentApp,
        close: () => {},
      };

    case "ws": {
      const stream = createWebSocketStream(config.url, config.options);
      return {
        target: stream,
        close: () => {
          void stream.writable.abort().catch(() => {});
        },
      };
    }

    case "http": {
      const stream = createHttpStream(config.url, config.options);
      return {
        target: stream,
        close: () => {
          void stream.writable.abort().catch(() => {});
        },
      };
    }

    case "stdio": {
      if (config.host.acp === undefined) {
        throw new Error(
          `Host platform "${config.host.platform}" does not support local ACP stdio spawning. Use "ws" or "http" transport instead.`,
        );
      }
      const proc: SpawnedProcessStream = await config.host.acp.spawn(
        config.command,
        config.args ?? [],
        config.spawnOptions,
      );
      const stream = ndJsonStream(proc.writable, proc.readable);
      return {
        target: stream,
        close: () => {
          proc.kill();
        },
      };
    }

    default: {
      config satisfies never;
      throw new Error("Unsupported ACP transport kind");
    }
  }
}
