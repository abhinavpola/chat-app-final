import path from "node:path";

const WASM_PATH = path.resolve(import.meta.dir, "../../../build/wasm/chat_kernels.wasm");

type WasmExports = {
  memory: WebAssembly.Memory;
  chat_wasm_alloc: (len: number) => number;
  chat_wasm_free: (ptr: number, len: number) => void;
  chat_yiq_diff_rgba: (
    imgA: number,
    imgB: number,
    width: number,
    height: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    threshold: number,
    diffOut: number,
    outDeltaSum: number,
  ) => number;
  chat_search_corpus: (
    corpus: number,
    docOffsets: number,
    docCount: number,
    needle: number,
    needleLen: number,
    outMatches: number,
    maxMatches: number,
  ) => number;
};

export type WasmKernels = {
  readonly yiqDiffRgba: (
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
  ) => { readonly mismatchedPixels: number; readonly deltaSum: number };
  readonly stageCorpus: (
    corpus: Uint8Array,
    docOffsets: Uint32Array,
  ) => {
    readonly search: (needle: Uint8Array, outMatches: Uint32Array) => number;
    readonly free: () => void;
  };
  readonly searchCorpusCopy: (
    corpus: Uint8Array,
    docOffsets: Uint32Array,
    docCount: number,
    needle: Uint8Array,
    outMatches: Uint32Array,
  ) => number;
};

export async function loadWasmKernels(wasmPath = WASM_PATH): Promise<WasmKernels> {
  const bytes = await Bun.file(wasmPath).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports as unknown as WasmExports;

  const alloc = (len: number): number => {
    const p = ex.chat_wasm_alloc(Math.max(8, len));
    if (p === 0) throw new Error(`WASM alloc failed for ${len} bytes`);
    return p;
  };

  return {
    yiqDiffRgba(imgA, imgB, width, height, x0, y0, x1, y1, threshold, diffOut) {
      const len = imgA.byteLength;
      const pA = alloc(len);
      const pB = alloc(len);
      const pDiff = diffOut !== null ? alloc(len) : 0;
      const pDelta = alloc(8);
      try {
        new Uint8Array(ex.memory.buffer, pA, len).set(imgA);
        new Uint8Array(ex.memory.buffer, pB, len).set(imgB);
        const mismatchedPixels = ex.chat_yiq_diff_rgba(
          pA,
          pB,
          width,
          height,
          x0,
          y0,
          x1,
          y1,
          threshold,
          pDiff,
          pDelta,
        );
        const deltaSum = new Float64Array(ex.memory.buffer, pDelta, 1)[0]!;
        if (diffOut !== null) {
          diffOut.set(new Uint8Array(ex.memory.buffer, pDiff, len));
        }
        return { mismatchedPixels, deltaSum };
      } finally {
        ex.chat_wasm_free(pDelta, 8);
        if (pDiff !== 0) ex.chat_wasm_free(pDiff, len);
        ex.chat_wasm_free(pB, len);
        ex.chat_wasm_free(pA, len);
      }
    },

    stageCorpus(corpus, docOffsets) {
      const docCount = docOffsets.length - 1;
      const pCorpus = alloc(corpus.byteLength);
      const pOffsets = alloc(docOffsets.byteLength);
      const pNeedle = alloc(256);
      const pMatches = alloc(docCount * 4);
      new Uint8Array(ex.memory.buffer, pCorpus, corpus.byteLength).set(corpus);
      new Uint32Array(ex.memory.buffer, pOffsets, docOffsets.length).set(docOffsets);
      return {
        search(needle, outMatches) {
          const nlen = Math.min(256, needle.byteLength);
          new Uint8Array(ex.memory.buffer, pNeedle, nlen).set(needle.subarray(0, nlen));
          const cap = Math.min(outMatches.length, docCount);
          const total = ex.chat_search_corpus(
            pCorpus,
            pOffsets,
            docCount,
            pNeedle,
            nlen,
            pMatches,
            cap,
          );
          const copyCount = Math.min(total, cap);
          outMatches.set(new Uint32Array(ex.memory.buffer, pMatches, copyCount));
          return total;
        },
        free() {
          ex.chat_wasm_free(pMatches, docCount * 4);
          ex.chat_wasm_free(pNeedle, 256);
          ex.chat_wasm_free(pOffsets, docOffsets.byteLength);
          ex.chat_wasm_free(pCorpus, corpus.byteLength);
        },
      };
    },

    searchCorpusCopy(corpus, docOffsets, docCount, needle, outMatches) {
      const pCorpus = alloc(corpus.byteLength);
      const pOffsets = alloc(docOffsets.byteLength);
      const pNeedle = alloc(needle.byteLength);
      const pMatches = alloc(outMatches.byteLength);
      try {
        new Uint8Array(ex.memory.buffer, pCorpus, corpus.byteLength).set(corpus);
        new Uint32Array(ex.memory.buffer, pOffsets, docOffsets.length).set(docOffsets);
        new Uint8Array(ex.memory.buffer, pNeedle, needle.byteLength).set(needle);
        const total = ex.chat_search_corpus(
          pCorpus,
          pOffsets,
          docCount,
          pNeedle,
          needle.byteLength,
          pMatches,
          outMatches.length,
        );
        const copyCount = Math.min(total, outMatches.length);
        outMatches.set(new Uint32Array(ex.memory.buffer, pMatches, copyCount));
        return total;
      } finally {
        ex.chat_wasm_free(pMatches, outMatches.byteLength);
        ex.chat_wasm_free(pNeedle, needle.byteLength);
        ex.chat_wasm_free(pOffsets, docOffsets.byteLength);
        ex.chat_wasm_free(pCorpus, corpus.byteLength);
      }
    },
  };
}
