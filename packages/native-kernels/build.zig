const std = @import("std");

pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{});

    // 1. Native shared library (.dylib / .so / .dll) for bun:ffi
    const native_lib = b.addLibrary(.{
        .linkage = .dynamic,
        .name = "chat_kernels",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/kernels.zig"),
            .target = target,
            .optimize = optimize,
            .strip = optimize != .debug,
        }),
    });
    b.installArtifact(native_lib);

    // 2. Freestanding WebAssembly module (.wasm) from the exact same Zig source
    const wasm_target = b.resolveTargetQuery(.{
        .cpu_arch = .wasm32,
        .os_tag = .freestanding,
    });
    const wasm_exe = b.addExecutable(.{
        .name = "chat_kernels",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/kernels.zig"),
            .target = wasm_target,
            .optimize = .ReleaseFast,
            .strip = true,
        }),
    });
    wasm_exe.entry = .disabled;
    wasm_exe.rdynamic = true;
    const install_wasm = b.addInstallArtifact(wasm_exe, .{
        .dest_dir = .{ .override = .{ .custom = "wasm" } },
    });
    b.getInstallStep().dependOn(&install_wasm.step);

    // 3. Unit tests
    const unit_tests = b.addTest(.{
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/kernels.zig"),
            .target = target,
            .optimize = optimize,
        }),
    });
    const run_tests = b.addRunArtifact(unit_tests);
    const test_step = b.step("test", "Run Zig kernel unit tests");
    test_step.dependOn(&run_tests.step);
}
