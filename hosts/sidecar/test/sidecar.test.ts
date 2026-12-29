import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "bun:test";
import { SidecarClient } from "../src/client.ts";

test("Zig desktop ACP + storage sidecar passes binary-framed stdio protocol suite", async () => {
  const bin = path.resolve(import.meta.dir, "../../../build/bin/chat-sidecar");
  if (!(await Bun.file(bin).exists())) return;

  const dir = await mkdtemp(path.join(os.tmpdir(), "chat-sidecar-test-"));
  const chunks: Uint8Array[] = [];
  const exitCodes: number[] = [];
  let resolveExit: (() => void) | null = null;
  const exitDone = new Promise<void>((r) => {
    resolveExit = r;
  });

  const client = new SidecarClient(bin, [`--data-dir=${dir}`], {
    onAcpData(_procId, bytes) {
      chunks.push(bytes);
    },
    onAcpExit(_procId, code) {
      exitCodes.push(code);
      resolveExit?.();
    },
  });

  try {
    const pong = await client.ping();
    expect(pong.ok).toBe(true);
    expect(pong.pid).toBeGreaterThan(0);
    expect(pong.rssBytes).toBeGreaterThan(0);

    // Storage round-trip including quotes, backslashes, newlines, and concurrent pipelined reads.
    expect(await client.storageGet("missing")).toBeNull();
    const tricky = JSON.stringify({ quote: '"hello"', slash: "a\\b\nc", unicode: "⚡🚀" });
    await client.storageSet("theme", tricky);
    const [a, b] = await Promise.all([client.storageGet("theme"), client.storageGet("missing")]);
    expect(a).toBe(tricky);
    expect(b).toBeNull();
    await client.storageRemove("theme");
    expect(await client.storageGet("theme")).toBeNull();

    // Error propagation for invalid spawn command.
    await expect(client.acpSpawn("/nonexistent-binary-xyz", [])).rejects.toThrow();

    // Verify raw binary subprocess piping (including NUL, newline, and high bytes) + exit event.
    const payload = new Uint8Array([0x00, 0x0a, 0x41, 0xfe, 0xff, 0x0d, 0x0a, 0x7a]);
    const procId = await client.acpSpawn("/bin/dd", ["bs=8", "count=1"]);
    await client.acpWrite(procId, payload);
    await exitDone;
    expect(exitCodes).toEqual([0]);
    expect(new Uint8Array(Buffer.concat(chunks))).toEqual(payload);

    chunks.length = 0;
    exitCodes.length = 0;
    const exitDone2 = new Promise<void>((r) => {
      resolveExit = r;
    });
    const proc2 = await client.acpSpawn("/bin/sh", ["-c", "read line && echo echo:$line"]);
    await client.acpWrite(proc2, new TextEncoder().encode("hello-binary-acp\n"));
    await exitDone2;
    expect(exitCodes).toEqual([0]);
    const text = new TextDecoder().decode(Buffer.concat(chunks));
    expect(text.trim()).toBe("echo:hello-binary-acp");
  } finally {
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
});
