import type { AcpSpawnOptions } from "@chat/core/contracts";

/**
 * Length-prefixed binary wire protocol over stdio:
 *   [u32 payloadLen LE][u8 op][u32 reqId LE][payload bytes...]
 * Total fixed header size: 9 bytes.
 */
export const FRAME_HEADER_BYTES = 9;

export const SidecarOp = {
  // Requests (Host -> Sidecar, reqId > 0)
  PING: 0x01,
  STORAGE_GET: 0x02,
  STORAGE_SET: 0x03,
  STORAGE_REMOVE: 0x04,
  ACP_SPAWN: 0x05,
  ACP_WRITE: 0x06,
  ACP_KILL: 0x07,

  // Responses (Sidecar -> Host, matching reqId)
  RES_OK_EMPTY: 0x80,
  RES_OK_NULL: 0x81,
  RES_OK_TEXT: 0x82,
  RES_OK_PING: 0x83,
  RES_ERR: 0x8f,

  // Unsolicited push events (Sidecar -> Host, reqId = 0)
  EVT_ACP_DATA: 0x90,
  EVT_ACP_EXIT: 0x91,
} as const;

export type SidecarOpCode = (typeof SidecarOp)[keyof typeof SidecarOp];

export type AcpSpawnPayload = {
  readonly command: string;
  readonly args: readonly string[];
  readonly options?: AcpSpawnOptions;
};

export type PingResult = {
  readonly ok: true;
  readonly pid: number;
  readonly rssBytes: number;
};

export function encodeFrame(op: SidecarOpCode, reqId: number, payload?: Uint8Array): Uint8Array {
  const payloadLen = payload?.byteLength ?? 0;
  const frame = new Uint8Array(FRAME_HEADER_BYTES + payloadLen);
  const view = new DataView(frame.buffer, frame.byteOffset, FRAME_HEADER_BYTES);
  view.setUint32(0, payloadLen, true);
  frame[4] = op;
  view.setUint32(5, reqId, true);
  if (payload !== undefined && payloadLen > 0) {
    frame.set(payload, FRAME_HEADER_BYTES);
  }
  return frame;
}
