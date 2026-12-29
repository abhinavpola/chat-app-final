import { expect, test } from "bun:test";
import { isNativeFfiAvailable, searchCorpusFfi, yiqDiffRgbaFfi } from "../src/ffi.ts";
import { loadWasmKernels } from "../src/wasm.ts";

test("Zig bun:ffi and Zig WASM kernels produce identical results", async () => {
  if (!isNativeFfiAvailable()) return;
  const wasm = await loadWasmKernels();

  // 1. YIQ perceptual RGBA pixel diff (including partial alpha & diff image output)
  const w = 16;
  const h = 16;
  const a = new Uint8Array(w * h * 4);
  const b = new Uint8Array(w * h * 4);
  for (let i = 0; i < a.length; i += 4) {
    a[i] = (i * 7) & 255;
    a[i + 1] = (i * 13) & 255;
    a[i + 2] = (i * 19) & 255;
    a[i + 3] = i % 16 === 0 ? 180 : 255;
    b[i] = a[i]!;
    b[i + 1] = a[i + 1]!;
    b[i + 2] = a[i + 2]!;
    b[i + 3] = a[i + 3]!;
  }
  for (let p = 20; p < 32; p++) {
    b[p * 4] = 255 - b[p * 4]!;
    b[p * 4 + 1] = 255 - b[p * 4 + 1]!;
  }

  const diffFfi = new Uint8Array(a.length);
  const diffWasm = new Uint8Array(a.length);
  const rFfi = yiqDiffRgbaFfi(a, b, w, h, 0, 0, w, h, 0.1, diffFfi)!;
  const rWasm = wasm.yiqDiffRgba(a, b, w, h, 0, 0, w, h, 0.1, diffWasm);
  expect(rFfi.mismatchedPixels).toBe(rWasm.mismatchedPixels);
  expect(rFfi.mismatchedPixels).toBeGreaterThan(0);
  expect(Math.abs(rFfi.deltaSum - rWasm.deltaSum)).toBeLessThan(1e-9);
  expect(diffFfi).toEqual(diffWasm);

  // 2. Full-text corpus search
  const enc = new TextEncoder();
  const docs = [
    "Streaming markdown in React Native",
    "Zig C-ABI compiles to FFI and WASM",
    "Oxc React Compiler zero bailouts",
    "Second ZIG mention here",
  ];
  const encodedDocs = docs.map((d) => enc.encode(d));
  const offsets = new Uint32Array(docs.length + 1);
  let totalLen = 0;
  for (let i = 0; i < encodedDocs.length; i++) {
    offsets[i] = totalLen;
    totalLen += encodedDocs[i]!.byteLength;
  }
  offsets[docs.length] = totalLen;
  const corpus = new Uint8Array(totalLen);
  for (let i = 0; i < encodedDocs.length; i++) corpus.set(encodedDocs[i]!, offsets[i]!);

  const needle = enc.encode("zig");
  const outFfi = new Uint32Array(8);
  const outWasm = new Uint32Array(8);
  const nFfi = searchCorpusFfi(corpus, offsets, docs.length, needle, outFfi);
  const staged = wasm.stageCorpus(corpus, offsets);
  const nWasm = staged.search(needle, outWasm);
  staged.free();
  expect(nFfi).toBe(2);
  expect(nWasm).toBe(2);
  expect(Array.from(outFfi.subarray(0, 2))).toEqual([1, 3]);
  expect(Array.from(outWasm.subarray(0, 2))).toEqual([1, 3]);
});
