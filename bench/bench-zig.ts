import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SidecarClient } from "../hosts/sidecar/src/client.ts";
import { searchCorpusFfi, yiqDiffRgbaFfi } from "../packages/native-kernels/src/ffi.ts";
import { loadWasmKernels } from "../packages/native-kernels/src/wasm.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const SIDECAR_BIN = path.join(ROOT, "build/bin/chat-sidecar");
const MAX_YIQ_DELTA = 35215;

const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const mib = (bytes: number) => +(bytes / 1048576).toFixed(2);
const kib = (bytes: number) => +(bytes / 1024).toFixed(1);

function benchFn(fn: () => number, warmup = 3, rounds = 11): number {
  for (let i = 0; i < warmup; i++) {
    if (fn() < 0) throw new Error("unreachable");
  }
  const times: number[] = [];
  for (let i = 0; i < rounds; i++) {
    const t0 = performance.now();
    const res = fn();
    times.push(performance.now() - t0);
    if (res < 0) throw new Error("unreachable");
  }
  return +median(times).toFixed(3);
}

async function benchSidecar(label: string, binaryPath: string) {
  const dir = await mkdtemp(path.join(os.tmpdir(), `bench-zig-sidecar-${label}-`));
  const coldMs: number[] = [];
  const rssMiB: number[] = [];
  try {
    for (let i = 0; i < 11; i++) {
      const t0 = performance.now();
      const c = new SidecarClient(binaryPath, [`--data-dir=${dir}`], {
        onAcpData() {},
        onAcpExit() {},
      });
      const pong = await c.ping();
      coldMs.push(performance.now() - t0);
      rssMiB.push(mib(pong.rssBytes));
      c.close();
    }

    let receivedBytes = 0;
    let resolveExit: (() => void) | null = null;
    const client = new SidecarClient(binaryPath, [`--data-dir=${dir}`], {
      onAcpData(_id, chunk) {
        receivedBytes += chunk.byteLength;
      },
      onAcpExit() {
        resolveExit?.();
      },
    });
    try {
      await client.storageSet("bench-key", "bench-value-payload-1234567890");
      for (let w = 0; w < 50; w++) await client.storageGet("bench-key");

      const getStart = performance.now();
      for (let i = 0; i < 1000; i++) {
        const v = await client.storageGet("bench-key");
        if (v !== "bench-value-payload-1234567890") throw new Error("storage mismatch");
      }
      const get1000Ms = performance.now() - getStart;

      const setStart = performance.now();
      for (let i = 0; i < 50; i++) {
        await client.storageSet("bench-key", `val-${i}`);
      }
      const set50Ms = performance.now() - setStart;

      // 4 MiB AppState-like JSON round-trip (tests double-JSON escaping overhead)
      const bigJson = JSON.stringify({
        threads: Array.from({ length: 45_000 }, (_, i) => ({
          id: `t_${i}`,
          text: `Turn ${i}: "quoted" code \\n \`const x = "hello";\` with markdown`,
        })),
      });
      const setBigRuns: number[] = [];
      const getBigRuns: number[] = [];
      for (let r = 0; r < 7; r++) {
        const t0 = performance.now();
        await client.storageSet("app_state", bigJson);
        setBigRuns.push(performance.now() - t0);
        const t1 = performance.now();
        const got = await client.storageGet("app_state");
        getBigRuns.push(performance.now() - t1);
        if (got?.length !== bigJson.length) throw new Error("big storage mismatch");
      }

      const pipeRuns: number[] = [];
      const expectedBytes = 65536 * 160;
      for (let r = 0; r < 5; r++) {
        receivedBytes = 0;
        const done = new Promise<void>((res) => {
          resolveExit = res;
        });
        const t0 = performance.now();
        await client.acpSpawn("/bin/dd", ["if=/dev/zero", "bs=65536", "count=160"]);
        await done;
        pipeRuns.push(performance.now() - t0);
        if (receivedBytes !== expectedBytes) {
          throw new Error(`Expected ${expectedBytes} bytes, got ${receivedBytes}`);
        }
      }
      const rssAfter = mib((await client.ping()).rssBytes);
      const binSizeKiB = kib((await stat(binaryPath)).size);

      return {
        sidecar: label,
        binaryKiB: binSizeKiB,
        coldStartMs: +median(coldMs).toFixed(2),
        idleRssMiB: median(rssMiB),
        rssAfter4MiBAnd10MiBPipeMiB: rssAfter,
        storageGet1000IpcMs: +get1000Ms.toFixed(2),
        storageSet50AtomicMs: +set50Ms.toFixed(2),
        storageSet4MiBJsonMs: +median(setBigRuns).toFixed(2),
        storageGet4MiBJsonMs: +median(getBigRuns).toFixed(2),
        acpPipe10MiBMs: +median(pipeRuns).toFixed(2),
      };
    } finally {
      client.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function yiqDiffJs(
  a: Uint8Array,
  b: Uint8Array,
  width: number,
  height: number,
  threshold: number,
  diffBuf: Uint8Array,
): number {
  const maxDelta = MAX_YIQ_DELTA * threshold * threshold;
  for (let i = 0; i < a.length; i += 4) {
    const lum = Math.round((a[i]! * 0.299 + a[i + 1]! * 0.587 + a[i + 2]! * 0.114) * 0.35);
    diffBuf[i] = lum;
    diffBuf[i + 1] = lum;
    diffBuf[i + 2] = lum;
    diffBuf[i + 3] = 255;
  }
  let mismatched = 0;
  let deltaSum = 0;
  const total = width * height;
  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const r1 = a[idx]!;
    const g1 = a[idx + 1]!;
    const b1 = a[idx + 2]!;
    const a1 = a[idx + 3]!;
    const r2 = b[idx]!;
    const g2 = b[idx + 1]!;
    const b2 = b[idx + 2]!;
    const a2 = b[idx + 3]!;
    if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) continue;
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    const y = dr * 0.29889531 + dg * 0.58662247 + db * 0.11448223;
    const i = dr * 0.59597799 - dg * 0.2741761 - db * 0.32180189;
    const q = dr * 0.21147017 - dg * 0.52261711 + db * 0.31114694;
    const delta = 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
    deltaSum += Math.sqrt(delta / MAX_YIQ_DELTA);
    if (delta > maxDelta) {
      mismatched++;
      diffBuf[idx] = 255;
      diffBuf[idx + 1] = 0;
      diffBuf[idx + 2] = 128;
      diffBuf[idx + 3] = 255;
    }
  }
  return mismatched + (deltaSum > 0 ? 0 : 0);
}

function buildCorpus(docCount: number) {
  const enc = new TextEncoder();
  const docs: string[] = [];
  for (let i = 0; i < docCount; i++) {
    const tag = i % 97 === 0 ? "Static Hermes arm64 JSI module" : "React Native Fabric virtualized";
    docs.push(
      `Turn ${i}: Evaluating ${tag} streaming performance with markdown code blocks, diff hunks, and queued agent permissions.`,
    );
  }
  const lowerDocs = docs.map((d) => d.toLowerCase());
  const encoded = docs.map((d) => enc.encode(d));
  const offsets = new Uint32Array(docCount + 1);
  let len = 0;
  for (let i = 0; i < docCount; i++) {
    offsets[i] = len;
    len += encoded[i]!.byteLength;
  }
  offsets[docCount] = len;
  const corpus = new Uint8Array(len);
  for (let i = 0; i < docCount; i++) corpus.set(encoded[i]!, offsets[i]!);
  return { docs, lowerDocs, corpus, offsets };
}

async function main() {
  const wasm = await loadWasmKernels();

  console.log("=== PART A: DESKTOP SIDECAR (END-TO-END BINARY IPC + OS SUBPROCESS) ===");
  console.log(JSON.stringify(await benchSidecar("zig-release-fast", SIDECAR_BIN)));

  console.log("\n=== PART B1: YIQ PIXEL DIFF (WITH FULL DIFF IMAGE & BOUNDARY COSTS) ===");
  for (const [label, w, h] of [
    ["128x128 (64 KiB)", 128, 128],
    ["1280x820 (4.0 MiB)", 1280, 820],
    ["2560x1600 (15.6 MiB)", 2560, 1600],
  ] as const) {
    const a = new Uint8Array(w * h * 4);
    const b = new Uint8Array(w * h * 4);
    for (let i = 0; i < a.length; i += 4) {
      a[i] = (i * 5) & 255;
      a[i + 1] = (i * 11) & 255;
      a[i + 2] = (i * 17) & 255;
      a[i + 3] = 255;
      b[i] = a[i]!;
      b[i + 1] = a[i + 1]!;
      b[i + 2] = a[i + 2]!;
      b[i + 3] = 255;
    }
    for (let p = 0; p < w * h; p += 10) {
      b[p * 4] = 255 - b[p * 4]!;
      b[p * 4 + 2] = 255 - b[p * 4 + 2]!;
    }
    const diffOut = new Uint8Array(a.length);
    const jsMs = benchFn(() => yiqDiffJs(a, b, w, h, 0.1, diffOut));
    const ffiMs = benchFn(
      () => yiqDiffRgbaFfi(a, b, w, h, 0, 0, w, h, 0.1, diffOut)!.mismatchedPixels,
    );
    const wasmMs = benchFn(
      () => wasm.yiqDiffRgba(a, b, w, h, 0, 0, w, h, 0.1, diffOut).mismatchedPixels,
    );
    console.log(
      JSON.stringify({
        kernel: `yiq-diff ${label}`,
        jsMs,
        zigFfiMs: ffiMs,
        zigWasmCopyMs: wasmMs,
        ffiVsJs: `${(jsMs / ffiMs).toFixed(2)}x`,
        wasmVsJs: `${(jsMs / wasmMs).toFixed(2)}x`,
      }),
    );
  }

  console.log("\n=== PART B2: 10,000-MESSAGE FULL-TEXT SEARCH (WITH BOUNDARY COSTS) ===");
  const enc = new TextEncoder();
  const { docs, lowerDocs, corpus, offsets } = buildCorpus(10_000);
  const queryStr = "Hermes";
  const queryLower = queryStr.toLowerCase();
  const outMatches = new Uint32Array(10_000);
  const staged = wasm.stageCorpus(corpus, offsets);
  try {
    const jsColdMs = benchFn(() => {
      let c = 0;
      for (let i = 0; i < docs.length; i++) {
        if (docs[i]!.toLowerCase().includes(queryLower)) outMatches[c++] = i;
      }
      return c;
    });
    const jsPreLowerMs = benchFn(() => {
      let c = 0;
      for (let i = 0; i < lowerDocs.length; i++) {
        if (lowerDocs[i]!.includes(queryLower)) outMatches[c++] = i;
      }
      return c;
    });
    const ffiMs = benchFn(() => {
      const needle = enc.encode(queryStr);
      return searchCorpusFfi(corpus, offsets, docs.length, needle, outMatches)!;
    });
    const wasmStagedMs = benchFn(() => {
      const needle = enc.encode(queryStr);
      return staged.search(needle, outMatches);
    });
    const wasmCopyMs = benchFn(() => {
      const needle = enc.encode(queryStr);
      return wasm.searchCorpusCopy(corpus, offsets, docs.length, needle, outMatches);
    });
    console.log(
      JSON.stringify({
        kernel: "search-10000-msgs",
        corpusMiB: mib(corpus.byteLength),
        jsToLowerMs: jsColdMs,
        jsPreLowerMs,
        zigFfiMs: ffiMs,
        zigWasmStagedMs: wasmStagedMs,
        zigWasmCopyEveryQueryMs: wasmCopyMs,
      }),
    );
  } finally {
    staged.free();
  }
}

await main();
