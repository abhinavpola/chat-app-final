import { describe, expect, test } from "bun:test";
import {
  decodePng,
  diffImages,
  diffPngBytes,
  encodePng,
  measureHexColorCoverage,
  type RgbaImage,
} from "../src/pixel-diff.ts";

function makeSolidImage(width: number, height: number, r: number, g: number, b: number): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  return { width, height, data };
}

describe("@chat/pixel-diff", () => {
  test("encodes and decodes RGBA PNG lossless and computes exact pixel diffs", () => {
    const base = makeSolidImage(40, 20, 13, 14, 17);
    const modified = makeSolidImage(40, 20, 13, 14, 17);
    for (let y = 0; y < 10; y += 1) {
      for (let x = 20; x < 40; x += 1) {
        const idx = (y * 40 + x) * 4;
        modified.data[idx] = 99;
        modified.data[idx + 1] = 102;
        modified.data[idx + 2] = 241;
      }
    }

    const pngA = encodePng(base);
    const pngB = encodePng(modified);
    const decoded = decodePng(pngB);
    expect(decoded.width).toBe(40);
    expect(decoded.height).toBe(20);

    const same = diffPngBytes(pngA, pngA);
    expect(same.mismatchedPixels).toBe(0);
    expect(same.mismatchRatio).toBe(0);

    const full = diffPngBytes(pngA, pngB, { generateDiffImage: true });
    expect(full.mismatchedPixels).toBe(200);
    expect(full.mismatchRatio).toBeCloseTo(0.25, 4);
    expect(full.diffImage).not.toBeNull();

    const leftRegion = diffImages(base, modified, {
      region: { x: 0, y: 0, width: 20, height: 20 },
    });
    expect(leftRegion.mismatchedPixels).toBe(0);

    const accentCoverage = measureHexColorCoverage(decoded, "#6366F1", {
      region: { x: 20, y: 0, width: 20, height: 10 },
    });
    expect(accentCoverage).toBe(1);
  });
});
