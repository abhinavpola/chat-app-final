import { deflateSync, inflateSync } from "node:zlib";
import { yiqDiffRgbaFfi } from "@chat/native-kernels/ffi";

export type RgbaImage = {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
};

export type PixelRect = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type PixelDiffOptions = {
  readonly threshold?: number;
  readonly region?: PixelRect;
  readonly generateDiffImage?: boolean;
};

export type PixelDiffResult = {
  readonly width: number;
  readonly height: number;
  readonly totalPixels: number;
  readonly mismatchedPixels: number;
  readonly mismatchRatio: number;
  readonly meanDelta: number;
  readonly diffImage: RgbaImage | null;
};

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset]! << 24) |
      (buf[offset + 1]! << 16) |
      (buf[offset + 2]! << 8) |
      buf[offset + 3]!) >>>
    0
  );
}

function writeU32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(pngBytes: Uint8Array): RgbaImage {
  if (pngBytes.length < 33) {
    throw new Error("Invalid PNG: buffer too short");
  }
  for (let i = 0; i < 8; i += 1) {
    if (pngBytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error("Invalid PNG signature");
    }
  }

  let width = 0;
  let height = 0;
  let colorType = 0;
  const idatChunks: Uint8Array[] = [];
  let offset = 8;

  while (offset + 12 <= pngBytes.length) {
    const length = readU32BE(pngBytes, offset);
    const type = String.fromCharCode(
      pngBytes[offset + 4]!,
      pngBytes[offset + 5]!,
      pngBytes[offset + 6]!,
      pngBytes[offset + 7]!,
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBytes.length) break;

    if (type === "IHDR") {
      width = readU32BE(pngBytes, dataStart);
      height = readU32BE(pngBytes, dataStart + 4);
      const bitDepth = pngBytes[dataStart + 8]!;
      colorType = pngBytes[dataStart + 9]!;
      const interlace = pngBytes[dataStart + 12]!;
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
        throw new Error(
          `Unsupported PNG format: bitDepth=${bitDepth} colorType=${colorType} interlace=${interlace}`,
        );
      }
    } else if (type === "IDAT") {
      idatChunks.push(pngBytes.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width === 0 || height === 0 || idatChunks.length === 0) {
    throw new Error("Invalid PNG: missing IHDR or IDAT");
  }

  const totalCompressed = idatChunks.reduce((acc, c) => acc + c.length, 0);
  const compressed = new Uint8Array(totalCompressed);
  let pos = 0;
  for (const chunk of idatChunks) {
    compressed.set(chunk, pos);
    pos += chunk.length;
  }

  const raw = new Uint8Array(inflateSync(compressed));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const recon = new Uint8Array(height * stride);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]!;
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const val = raw[srcRow + x]!;
      const left = x >= bpp ? recon[dstRow + x - bpp]! : 0;
      const up = y > 0 ? recon[dstRow - stride + x]! : 0;
      const upLeft = y > 0 && x >= bpp ? recon[dstRow - stride + x - bpp]! : 0;
      let out: number;
      switch (filter) {
        case 0:
          out = val;
          break;
        case 1:
          out = (val + left) & 0xff;
          break;
        case 2:
          out = (val + up) & 0xff;
          break;
        case 3:
          out = (val + ((left + up) >>> 1)) & 0xff;
          break;
        case 4:
          out = (val + paethPredictor(left, up, upLeft)) & 0xff;
          break;
        default:
          throw new Error(`Unsupported PNG scanline filter: ${filter}`);
      }
      recon[dstRow + x] = out;
    }
  }

  if (bpp === 4) {
    return { width, height, data: recon };
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
    rgba[j] = recon[i]!;
    rgba[j + 1] = recon[i + 1]!;
    rgba[j + 2] = recon[i + 2]!;
    rgba[j + 3] = 255;
  }
  return { width, height, data: rgba };
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

export function encodePng(image: RgbaImage): Uint8Array {
  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, image.width);
  writeU32BE(ihdr, 4, image.height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = image.width * 4;
  const raw = new Uint8Array(image.height * (stride + 1));
  for (let y = 0; y < image.height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    raw.set(image.data.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }
  const compressed = new Uint8Array(deflateSync(raw));

  const chunks = [
    PNG_SIGNATURE,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", new Uint8Array(0)),
  ];
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function colorDeltaYiq(a: Uint8Array, b: Uint8Array, idx: number): number {
  let r1 = a[idx]!;
  let g1 = a[idx + 1]!;
  let b1 = a[idx + 2]!;
  const a1 = a[idx + 3]!;
  let r2 = b[idx]!;
  let g2 = b[idx + 1]!;
  let b2 = b[idx + 2]!;
  const a2 = b[idx + 3]!;

  if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) return 0;

  if (a1 < 255) {
    const alpha = a1 / 255;
    r1 = r1 * alpha + 255 * (1 - alpha);
    g1 = g1 * alpha + 255 * (1 - alpha);
    b1 = b1 * alpha + 255 * (1 - alpha);
  }
  if (a2 < 255) {
    const alpha = a2 / 255;
    r2 = r2 * alpha + 255 * (1 - alpha);
    g2 = g2 * alpha + 255 * (1 - alpha);
    b2 = b2 * alpha + 255 * (1 - alpha);
  }

  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const y = dr * 0.29889531 + dg * 0.58662247 + db * 0.11448223;
  const i = dr * 0.59597799 - dg * 0.2741761 - db * 0.32180189;
  const q = dr * 0.21147017 - dg * 0.52261711 + db * 0.31114694;
  return 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
}

const MAX_YIQ_DELTA = 35215;

export function diffImages(
  imgA: RgbaImage,
  imgB: RgbaImage,
  options: PixelDiffOptions = {},
): PixelDiffResult {
  if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
    throw new Error(
      `Image dimensions mismatch: ${imgA.width}x${imgA.height} vs ${imgB.width}x${imgB.height}`,
    );
  }
  const threshold = options.threshold ?? 0.1;
  const maxDelta = MAX_YIQ_DELTA * threshold * threshold;
  const region = options.region ?? { x: 0, y: 0, width: imgA.width, height: imgA.height };
  const x0 = Math.max(0, Math.floor(region.x));
  const y0 = Math.max(0, Math.floor(region.y));
  const x1 = Math.min(imgA.width, Math.floor(region.x + region.width));
  const y1 = Math.min(imgA.height, Math.floor(region.y + region.height));

  const diffBuf = options.generateDiffImage ? new Uint8Array(imgA.width * imgA.height * 4) : null;
  const totalPixels = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const native = yiqDiffRgbaFfi(
    imgA.data,
    imgB.data,
    imgA.width,
    imgA.height,
    x0,
    y0,
    x1,
    y1,
    threshold,
    diffBuf,
  );
  if (native !== null) {
    return {
      width: imgA.width,
      height: imgA.height,
      totalPixels,
      mismatchedPixels: native.mismatchedPixels,
      mismatchRatio: totalPixels > 0 ? native.mismatchedPixels / totalPixels : 0,
      meanDelta: totalPixels > 0 ? native.deltaSum / totalPixels : 0,
      diffImage:
        diffBuf !== null ? { width: imgA.width, height: imgA.height, data: diffBuf } : null,
    };
  }

  if (diffBuf !== null) {
    for (let i = 0; i < imgA.data.length; i += 4) {
      const lum = Math.round(
        (imgA.data[i]! * 0.299 + imgA.data[i + 1]! * 0.587 + imgA.data[i + 2]! * 0.114) * 0.35,
      );
      diffBuf[i] = lum;
      diffBuf[i + 1] = lum;
      diffBuf[i + 2] = lum;
      diffBuf[i + 3] = 255;
    }
  }

  let mismatchedPixels = 0;
  let deltaSum = 0;

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const idx = (y * imgA.width + x) * 4;
      const delta = colorDeltaYiq(imgA.data, imgB.data, idx);
      deltaSum += Math.sqrt(delta / MAX_YIQ_DELTA);
      if (delta > maxDelta) {
        mismatchedPixels += 1;
        if (diffBuf !== null) {
          diffBuf[idx] = 255;
          diffBuf[idx + 1] = 0;
          diffBuf[idx + 2] = 128;
          diffBuf[idx + 3] = 255;
        }
      }
    }
  }

  return {
    width: imgA.width,
    height: imgA.height,
    totalPixels,
    mismatchedPixels,
    mismatchRatio: totalPixels > 0 ? mismatchedPixels / totalPixels : 0,
    meanDelta: totalPixels > 0 ? deltaSum / totalPixels : 0,
    diffImage: diffBuf !== null ? { width: imgA.width, height: imgA.height, data: diffBuf } : null,
  };
}

export function diffPngBytes(
  pngA: Uint8Array,
  pngB: Uint8Array,
  options: PixelDiffOptions = {},
): PixelDiffResult {
  return diffImages(decodePng(pngA), decodePng(pngB), options);
}

function parseHexRgb(hex: string): readonly [number, number, number] {
  const clean = hex.replace(/^#/, "");
  if (clean.length !== 6) {
    throw new Error(`Expected 6-digit hex color, got "${hex}"`);
  }
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

export function measureHexColorCoverage(
  image: RgbaImage,
  targetHex: string,
  options: { readonly region?: PixelRect; readonly maxChannelDist?: number } = {},
): number {
  const [tr, tg, tb] = parseHexRgb(targetHex);
  const tol = options.maxChannelDist ?? 18;
  const region = options.region ?? { x: 0, y: 0, width: image.width, height: image.height };
  const x0 = Math.max(0, Math.floor(region.x));
  const y0 = Math.max(0, Math.floor(region.y));
  const x1 = Math.min(image.width, Math.floor(region.x + region.width));
  const y1 = Math.min(image.height, Math.floor(region.y + region.height));

  let matched = 0;
  let total = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      total += 1;
      const idx = (y * image.width + x) * 4;
      if (
        Math.abs(image.data[idx]! - tr) <= tol &&
        Math.abs(image.data[idx + 1]! - tg) <= tol &&
        Math.abs(image.data[idx + 2]! - tb) <= tol
      ) {
        matched += 1;
      }
    }
  }
  return total > 0 ? matched / total : 0;
}
