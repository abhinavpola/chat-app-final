import { existsSync } from "node:fs";
import path from "node:path";
import { dlopen, FFIType, suffix, type Pointer } from "bun:ffi";

const LIB_PATH = path.resolve(import.meta.dir, `../../../build/lib/libchat_kernels.${suffix}`);

type NativeSymbols = {
  chat_yiq_diff_rgba: (
    imgA: Uint8Array,
    imgB: Uint8Array,
    width: number,
    height: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    threshold: number,
    diffOut: Uint8Array | Pointer | null,
    outDeltaSum: Float64Array,
  ) => number;
  chat_search_corpus: (
    corpus: Uint8Array,
    docOffsets: Uint32Array,
    docCount: number,
    needle: Uint8Array,
    needleLen: number,
    outMatches: Uint32Array,
    maxMatches: number,
  ) => number;
};

let cachedSymbols: NativeSymbols | null | undefined;
const deltaSumOut = new Float64Array(1);

function loadSymbols(): NativeSymbols | null {
  if (cachedSymbols !== undefined) return cachedSymbols;
  if (!existsSync(LIB_PATH)) {
    cachedSymbols = null;
    return null;
  }
  const lib = dlopen(LIB_PATH, {
    chat_yiq_diff_rgba: {
      args: [
        FFIType.ptr,
        FFIType.ptr,
        FFIType.u32,
        FFIType.u32,
        FFIType.u32,
        FFIType.u32,
        FFIType.u32,
        FFIType.u32,
        FFIType.f64,
        FFIType.ptr,
        FFIType.ptr,
      ],
      returns: FFIType.u32,
    },
    chat_search_corpus: {
      args: [
        FFIType.ptr,
        FFIType.ptr,
        FFIType.u32,
        FFIType.ptr,
        FFIType.u32,
        FFIType.ptr,
        FFIType.u32,
      ],
      returns: FFIType.u32,
    },
  });
  cachedSymbols = lib.symbols as unknown as NativeSymbols;
  return cachedSymbols;
}

export function isNativeFfiAvailable(): boolean {
  return loadSymbols() !== null;
}

export function yiqDiffRgbaFfi(
  imgA: Uint8Array,
  imgB: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  threshold: number,
  diffOut: Uint8Array | null,
): { readonly mismatchedPixels: number; readonly deltaSum: number } | null {
  const syms = loadSymbols();
  if (syms === null) return null;
  deltaSumOut[0] = 0;
  const mismatchedPixels = syms.chat_yiq_diff_rgba(
    imgA,
    imgB,
    width,
    height,
    x0,
    y0,
    x1,
    y1,
    threshold,
    diffOut,
    deltaSumOut,
  );
  return { mismatchedPixels, deltaSum: deltaSumOut[0]! };
}

export function searchCorpusFfi(
  corpus: Uint8Array,
  docOffsets: Uint32Array,
  docCount: number,
  needle: Uint8Array,
  outMatches: Uint32Array,
): number | null {
  const syms = loadSymbols();
  if (syms === null) return null;
  return syms.chat_search_corpus(
    corpus,
    docOffsets,
    docCount,
    needle,
    needle.byteLength,
    outMatches,
    outMatches.length,
  );
}
