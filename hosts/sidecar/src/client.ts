import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { EventEmitter } from "node:events";
import type { AcpSpawnOptions } from "@chat/core/contracts";
import {
  encodeFrame,
  FRAME_HEADER_BYTES,
  SidecarOp,
  type AcpSpawnPayload,
  type PingResult,
  type SidecarOpCode,
} from "./protocol.ts";

export type SidecarListeners = {
  readonly onAcpData: (procId: string, chunk: Uint8Array) => void;
  readonly onAcpExit: (procId: string, code: number) => void;
};

type PendingCall = {
  readonly resolve: (value: unknown) => void;
  readonly reject: (err: Error) => void;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class SidecarClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingCall>();
  private readonly listeners: SidecarListeners;
  private nextId = 0;
  private rxBuf = new Uint8Array(0);
  private rxLen = 0;
  private closed = false;

  constructor(command: string, args: readonly string[], listeners: SidecarListeners) {
    this.listeners = listeners;
    this.child = spawn(command, [...args], { stdio: ["pipe", "pipe", "pipe"] });
    this.child.stdout.on("data", (chunk: Buffer) => this.onChunk(chunk));

    const events = this.child as unknown as EventEmitter;
    events.on("exit", (code: number | null) => {
      this.closed = true;
      for (const [, call] of this.pending) {
        call.reject(new Error(`Sidecar exited with code ${String(code ?? 0)}`));
      }
      this.pending.clear();
    });
  }

  private onChunk(chunk: Uint8Array): void {
    // Fast path: process directly when rxBuf is empty and chunk contains >=1 complete frame.
    let buf: Uint8Array;
    let len: number;
    if (this.rxLen === 0) {
      buf = chunk;
      len = chunk.byteLength;
    } else {
      const needed = this.rxLen + chunk.byteLength;
      if (needed > this.rxBuf.byteLength) {
        const grown = new Uint8Array(Math.max(needed, this.rxBuf.byteLength * 2, 65536));
        grown.set(this.rxBuf.subarray(0, this.rxLen), 0);
        this.rxBuf = grown;
      }
      this.rxBuf.set(chunk, this.rxLen);
      this.rxLen = needed;
      buf = this.rxBuf;
      len = this.rxLen;
    }

    const view = new DataView(buf.buffer, buf.byteOffset, len);
    let pos = 0;
    while (pos + FRAME_HEADER_BYTES <= len) {
      const payloadLen = view.getUint32(pos, true);
      const frameEnd = pos + FRAME_HEADER_BYTES + payloadLen;
      if (frameEnd > len) break;

      const op = buf[pos + 4]!;
      const reqId = view.getUint32(pos + 5, true);
      const payload = buf.subarray(pos + FRAME_HEADER_BYTES, frameEnd);
      this.handleFrame(op, reqId, payload);
      pos = frameEnd;
    }

    const remaining = len - pos;
    if (remaining === 0) {
      this.rxLen = 0;
    } else if (buf === chunk) {
      if (remaining > this.rxBuf.byteLength) {
        this.rxBuf = new Uint8Array(Math.max(remaining, 65536));
      }
      this.rxBuf.set(chunk.subarray(pos), 0);
      this.rxLen = remaining;
    } else if (pos > 0) {
      this.rxBuf.copyWithin(0, pos, len);
      this.rxLen = remaining;
    }
  }

  private handleFrame(op: number, reqId: number, payload: Uint8Array): void {
    if (op === SidecarOp.EVT_ACP_DATA) {
      if (payload.byteLength < 2) return;
      const pidLen = payload[0]! | (payload[1]! << 8);
      const procId = decoder.decode(payload.subarray(2, 2 + pidLen));
      // Copy slice so caller can safely retain it after rxBuf reuse.
      const data = payload.slice(2 + pidLen);
      this.listeners.onAcpData(procId, data);
      return;
    }
    if (op === SidecarOp.EVT_ACP_EXIT) {
      if (payload.byteLength < 4) return;
      const view = new DataView(payload.buffer, payload.byteOffset, 4);
      const code = view.getInt32(0, true);
      const procId = decoder.decode(payload.subarray(4));
      this.listeners.onAcpExit(procId, code);
      return;
    }

    const call = this.pending.get(reqId);
    if (call === undefined) return;
    this.pending.delete(reqId);

    switch (op) {
      case SidecarOp.RES_OK_EMPTY:
      case SidecarOp.RES_OK_NULL:
        call.resolve(null);
        return;
      case SidecarOp.RES_OK_TEXT:
        call.resolve(decoder.decode(payload));
        return;
      case SidecarOp.RES_OK_PING: {
        const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
        const result: PingResult = {
          ok: true,
          pid: view.getInt32(0, true),
          rssBytes: Number(view.getBigUint64(4, true)),
        };
        call.resolve(result);
        return;
      }
      case SidecarOp.RES_ERR:
        call.reject(new Error(decoder.decode(payload)));
        return;
      default:
        call.reject(new Error(`Unknown sidecar response op: 0x${op.toString(16)}`));
    }
  }

  private send<T>(op: SidecarOpCode, payload?: Uint8Array): Promise<T> {
    if (this.closed || this.child.stdin.destroyed) {
      return Promise.reject(new Error("Sidecar is closed"));
    }
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      this.child.stdin.write(encodeFrame(op, id, payload));
    });
  }

  ping(): Promise<PingResult> {
    return this.send<PingResult>(SidecarOp.PING);
  }

  storageGet(key: string): Promise<string | null> {
    return this.send<string | null>(SidecarOp.STORAGE_GET, encoder.encode(key));
  }

  async storageSet(key: string, value: string): Promise<void> {
    const kBytes = encoder.encode(key);
    const vBytes = encoder.encode(value);
    const payload = new Uint8Array(4 + kBytes.byteLength + vBytes.byteLength);
    new DataView(payload.buffer).setUint32(0, kBytes.byteLength, true);
    payload.set(kBytes, 4);
    payload.set(vBytes, 4 + kBytes.byteLength);
    await this.send<null>(SidecarOp.STORAGE_SET, payload);
  }

  async storageRemove(key: string): Promise<void> {
    await this.send<null>(SidecarOp.STORAGE_REMOVE, encoder.encode(key));
  }

  acpSpawn(command: string, args: readonly string[], options?: AcpSpawnOptions): Promise<string> {
    const body: AcpSpawnPayload = { command, args, options };
    return this.send<string>(SidecarOp.ACP_SPAWN, encoder.encode(JSON.stringify(body)));
  }

  async acpWrite(procId: string, chunk: Uint8Array): Promise<void> {
    const pidBytes = encoder.encode(procId);
    const payload = new Uint8Array(2 + pidBytes.byteLength + chunk.byteLength);
    payload[0] = pidBytes.byteLength & 0xff;
    payload[1] = (pidBytes.byteLength >> 8) & 0xff;
    payload.set(pidBytes, 2);
    payload.set(chunk, 2 + pidBytes.byteLength);
    await this.send<null>(SidecarOp.ACP_WRITE, payload);
  }

  async acpKill(procId: string): Promise<void> {
    await this.send<null>(SidecarOp.ACP_KILL, encoder.encode(procId));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.child.stdin.end();
    this.child.kill();
  }
}
