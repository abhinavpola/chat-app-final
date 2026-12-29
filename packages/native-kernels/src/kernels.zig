const std = @import("std");
const builtin = @import("builtin");

const MAX_YIQ_DELTA: f64 = 35215.0;

// Dynamic allocator exports for wasm32-freestanding callers (JS linear memory).
export fn chat_wasm_alloc(len: usize) ?[*]u8 {
    if (comptime builtin.cpu.arch != .wasm32) return null;
    const slice = std.heap.wasm_allocator.alignedAlloc(u8, .@"8", len) catch return null;
    return slice.ptr;
}

export fn chat_wasm_free(ptr: [*]u8, len: usize) void {
    if (comptime builtin.cpu.arch != .wasm32) return;
    const aligned: [*]align(8) u8 = @alignCast(ptr);
    std.heap.wasm_allocator.free(aligned[0..len]);
}

inline fn colorDeltaYiq(a: [*]const u8, b: [*]const u8, idx: usize) f64 {
    const r1_u8 = a[idx];
    const g1_u8 = a[idx + 1];
    const b1_u8 = a[idx + 2];
    const a1_u8 = a[idx + 3];
    const r2_u8 = b[idx];
    const g2_u8 = b[idx + 1];
    const b2_u8 = b[idx + 2];
    const a2_u8 = b[idx + 3];

    if (a1_u8 == a2_u8 and r1_u8 == r2_u8 and g1_u8 == g2_u8 and b1_u8 == b2_u8) return 0.0;

    var r1: f64 = @floatFromInt(r1_u8);
    var g1: f64 = @floatFromInt(g1_u8);
    var b1: f64 = @floatFromInt(b1_u8);
    var r2: f64 = @floatFromInt(r2_u8);
    var g2: f64 = @floatFromInt(g2_u8);
    var b2: f64 = @floatFromInt(b2_u8);

    if (a1_u8 < 255) {
        const alpha = @as(f64, @floatFromInt(a1_u8)) / 255.0;
        const inv = 255.0 * (1.0 - alpha);
        r1 = r1 * alpha + inv;
        g1 = g1 * alpha + inv;
        b1 = b1 * alpha + inv;
    }
    if (a2_u8 < 255) {
        const alpha = @as(f64, @floatFromInt(a2_u8)) / 255.0;
        const inv = 255.0 * (1.0 - alpha);
        r2 = r2 * alpha + inv;
        g2 = g2 * alpha + inv;
        b2 = b2 * alpha + inv;
    }

    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    const y = dr * 0.29889531 + dg * 0.58662247 + db * 0.11448223;
    const i = dr * 0.59597799 - dg * 0.2741761 - db * 0.32180189;
    const q = dr * 0.21147017 - dg * 0.52261711 + db * 0.31114694;
    return 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
}

/// Kernel 1: Perceptual YIQ RGBA pixel diff — bit-compatible with tools/pixel-diff.
/// Writes deltaSum into `out_delta_sum[0]` and returns mismatched pixel count.
/// If `diff_out` is non-null, writes dimmed grayscale base + #FF0080 magenta diff pixels.
export fn chat_yiq_diff_rgba(
    img_a: [*]const u8,
    img_b: [*]const u8,
    width: u32,
    height: u32,
    x0: u32,
    y0: u32,
    x1: u32,
    y1: u32,
    threshold: f64,
    diff_out: ?[*]u8,
    out_delta_sum: *f64,
) u32 {
    const w: usize = @intCast(width);
    const h: usize = @intCast(height);
    const max_delta = MAX_YIQ_DELTA * threshold * threshold;

    if (diff_out) |out| {
        const total_bytes = w * h * 4;
        var idx: usize = 0;
        while (idx < total_bytes) : (idx += 4) {
            const lum_f = (@as(f64, @floatFromInt(img_a[idx])) * 0.299 +
                @as(f64, @floatFromInt(img_a[idx + 1])) * 0.587 +
                @as(f64, @floatFromInt(img_a[idx + 2])) * 0.114) * 0.35;
            const lum: u8 = @intFromFloat(@round(lum_f));
            out[idx] = lum;
            out[idx + 1] = lum;
            out[idx + 2] = lum;
            out[idx + 3] = 255;
        }
    }

    var mismatched: u32 = 0;
    var delta_sum: f64 = 0.0;
    const ux0: usize = @intCast(x0);
    const uy0: usize = @intCast(y0);
    const ux1: usize = @intCast(x1);
    const uy1: usize = @intCast(y1);

    var y = uy0;
    while (y < uy1) : (y += 1) {
        const row_base = y * w;
        var x = ux0;
        while (x < ux1) : (x += 1) {
            const idx = (row_base + x) * 4;
            const delta = colorDeltaYiq(img_a, img_b, idx);
            if (delta != 0.0) {
                delta_sum += @sqrt(delta / MAX_YIQ_DELTA);
                if (delta > max_delta) {
                    mismatched += 1;
                    if (diff_out) |out| {
                        out[idx] = 255;
                        out[idx + 1] = 0;
                        out[idx + 2] = 128;
                        out[idx + 3] = 255;
                    }
                }
            }
        }
    }

    out_delta_sum.* = delta_sum;
    return mismatched;
}

inline fn asciiLower(c: u8) u8 {
    return if (c >= 'A' and c <= 'Z') c + 32 else c;
}

/// Kernel 2: Case-insensitive substring search over a contiguous UTF-8 message corpus.
/// `doc_offsets` has length `doc_count + 1` (CSR byte offsets into `corpus`).
/// Writes matching doc indices into `out_matches[0..max_matches]` and returns total matches.
export fn chat_search_corpus(
    corpus: [*]const u8,
    doc_offsets: [*]const u32,
    doc_count: u32,
    needle: [*]const u8,
    needle_len: u32,
    out_matches: [*]u32,
    max_matches: u32,
) u32 {
    const nlen: usize = @intCast(needle_len);
    if (nlen == 0) return 0;

    var lower_buf: [256]u8 = undefined;
    const capped = @min(nlen, lower_buf.len);
    for (0..capped) |i| lower_buf[i] = asciiLower(needle[i]);
    const first_lo = lower_buf[0];
    const first_hi: u8 = if (first_lo >= 'a' and first_lo <= 'z') first_lo - 32 else first_lo;

    var total: u32 = 0;
    const count: usize = @intCast(doc_count);
    for (0..count) |doc_idx| {
        const start: usize = @intCast(doc_offsets[doc_idx]);
        const end: usize = @intCast(doc_offsets[doc_idx + 1]);
        if (end < start + capped) continue;

        const limit = end - capped;
        var pos = start;
        var found = false;
        while (pos <= limit) : (pos += 1) {
            const c0 = corpus[pos];
            if (c0 != first_lo and c0 != first_hi) continue;
            var j: usize = 1;
            while (j < capped and asciiLower(corpus[pos + j]) == lower_buf[j]) : (j += 1) {}
            if (j == capped) {
                found = true;
                break;
            }
        }
        if (found) {
            if (total < max_matches) {
                out_matches[total] = @intCast(doc_idx);
            }
            total += 1;
        }
    }
    return total;
}

test "yiq diff matches identical and mismatched pixels" {
    const a = [_]u8{ 10, 20, 30, 255, 255, 0, 0, 255 };
    const b = [_]u8{ 10, 20, 30, 255, 0, 255, 0, 255 };
    var diff: [8]u8 = undefined;
    var delta_sum: f64 = 0;
    const count = chat_yiq_diff_rgba(&a, &b, 2, 1, 0, 0, 2, 1, 0.1, &diff, &delta_sum);
    try std.testing.expectEqual(@as(u32, 1), count);
    try std.testing.expect(delta_sum > 0.5);
    try std.testing.expectEqual(@as(u8, 255), diff[4]);
    try std.testing.expectEqual(@as(u8, 0), diff[5]);
    try std.testing.expectEqual(@as(u8, 128), diff[6]);
}

test "search corpus finds case-insensitive matches" {
    const corpus = "Hello WorldReact CompilerZig FFI Native";
    const offsets = [_]u32{ 0, 11, 25, 39 };
    var out: [4]u32 = undefined;
    const needle = "compiler";
    const n = chat_search_corpus(corpus.ptr, &offsets, 3, needle.ptr, needle.len, &out, 4);
    try std.testing.expectEqual(@as(u32, 1), n);
    try std.testing.expectEqual(@as(u32, 1), out[0]);
}
