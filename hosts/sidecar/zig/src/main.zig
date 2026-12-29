const std = @import("std");
const builtin = @import("builtin");

const Io = std.Io;
const Allocator = std.mem.Allocator;

const HEADER_BYTES: usize = 9;

const Op = struct {
    const PING: u8 = 0x01;
    const STORAGE_GET: u8 = 0x02;
    const STORAGE_SET: u8 = 0x03;
    const STORAGE_REMOVE: u8 = 0x04;
    const ACP_SPAWN: u8 = 0x05;
    const ACP_WRITE: u8 = 0x06;
    const ACP_KILL: u8 = 0x07;

    const RES_OK_EMPTY: u8 = 0x80;
    const RES_OK_NULL: u8 = 0x81;
    const RES_OK_TEXT: u8 = 0x82;
    const RES_OK_PING: u8 = 0x83;
    const RES_ERR: u8 = 0x8f;

    const EVT_ACP_DATA: u8 = 0x90;
    const EVT_ACP_EXIT: u8 = 0x91;
};

const ManagedProc = struct {
    id: []u8,
    child: std.process.Child,
    killed: std.atomic.Value(bool) = .init(false),
    io_lock: Io.Mutex = .init,
};

fn writeHeader(hdr: *[HEADER_BYTES]u8, payload_len: u32, op: u8, req_id: u32) void {
    std.mem.writeInt(u32, hdr[0..4], payload_len, .little);
    hdr[4] = op;
    std.mem.writeInt(u32, hdr[5..9], req_id, .little);
}

const Sidecar = struct {
    gpa: Allocator,
    io: Io,
    environ_map: *std.process.Environ.Map,
    data_dir: []const u8,
    stdout_lock: Io.Mutex = .init,
    procs_lock: Io.Mutex = .init,
    procs: std.StringHashMapUnmanaged(*ManagedProc) = .empty,
    proc_seq: u64 = 0,
    storage_loaded: bool = false,
    storage: std.StringHashMapUnmanaged([]u8) = .empty,

    fn emitFrame(self: *Sidecar, op: u8, req_id: u32, payload: []const u8) void {
        var hdr: [HEADER_BYTES]u8 = undefined;
        writeHeader(&hdr, @intCast(payload.len), op, req_id);
        self.stdout_lock.lockUncancelable(self.io);
        defer self.stdout_lock.unlock(self.io);
        const out = Io.File.stdout();
        out.writeStreamingAll(self.io, &hdr) catch {};
        if (payload.len > 0) {
            out.writeStreamingAll(self.io, payload) catch {};
        }
    }

    fn emitFrameParts(self: *Sidecar, op: u8, req_id: u32, prefix: []const u8, body: []const u8) void {
        var hdr: [HEADER_BYTES]u8 = undefined;
        writeHeader(&hdr, @intCast(prefix.len + body.len), op, req_id);
        self.stdout_lock.lockUncancelable(self.io);
        defer self.stdout_lock.unlock(self.io);
        const out = Io.File.stdout();
        out.writeStreamingAll(self.io, &hdr) catch {};
        if (prefix.len > 0) out.writeStreamingAll(self.io, prefix) catch {};
        if (body.len > 0) out.writeStreamingAll(self.io, body) catch {};
    }

    fn emitOkEmpty(self: *Sidecar, id: u32) void {
        self.emitFrame(Op.RES_OK_EMPTY, id, &.{});
    }

    fn emitErr(self: *Sidecar, id: u32, msg: []const u8) void {
        self.emitFrame(Op.RES_ERR, id, msg);
    }

    fn emitAcpData(self: *Sidecar, proc_id: []const u8, bytes: []const u8) void {
        // Zero heap allocation, zero base64: [9B header][2B pidLen][procId][raw bytes]
        var prefix: [HEADER_BYTES + 2 + 64]u8 = undefined;
        const pid_len = proc_id.len;
        const payload_len: u32 = @intCast(2 + pid_len + bytes.len);
        writeHeader(prefix[0..HEADER_BYTES], payload_len, Op.EVT_ACP_DATA, 0);
        std.mem.writeInt(u16, prefix[HEADER_BYTES .. HEADER_BYTES + 2], @intCast(pid_len), .little);
        @memcpy(prefix[HEADER_BYTES + 2 .. HEADER_BYTES + 2 + pid_len], proc_id);
        const prefix_slice = prefix[0 .. HEADER_BYTES + 2 + pid_len];

        self.stdout_lock.lockUncancelable(self.io);
        defer self.stdout_lock.unlock(self.io);
        const out = Io.File.stdout();
        out.writeStreamingAll(self.io, prefix_slice) catch {};
        if (bytes.len > 0) out.writeStreamingAll(self.io, bytes) catch {};
    }

    fn emitAcpExit(self: *Sidecar, proc_id: []const u8, code: i32) void {
        var code_bytes: [4]u8 = undefined;
        std.mem.writeInt(i32, &code_bytes, code, .little);
        self.emitFrameParts(Op.EVT_ACP_EXIT, 0, &code_bytes, proc_id);
    }

    fn storageFilePath(self: *Sidecar, alloc: Allocator) ![]u8 {
        return std.fmt.allocPrint(alloc, "{s}/storage.json", .{self.data_dir});
    }

    fn ensureStorageLoaded(self: *Sidecar) !void {
        if (self.storage_loaded) return;
        self.storage_loaded = true;
        const path = try self.storageFilePath(self.gpa);
        defer self.gpa.free(path);
        const file = Io.Dir.openFileAbsolute(self.io, path, .{}) catch return;
        defer file.close(self.io);
        var buf: std.ArrayList(u8) = .empty;
        defer buf.deinit(self.gpa);
        var chunk: [8192]u8 = undefined;
        while (true) {
            const n = file.readStreaming(self.io, &.{&chunk}) catch break;
            if (n == 0) break;
            try buf.appendSlice(self.gpa, chunk[0..n]);
        }
        var parsed = std.json.parseFromSlice(std.json.Value, self.gpa, buf.items, .{}) catch return;
        defer parsed.deinit();
        if (parsed.value != .object) return;
        var it = parsed.value.object.iterator();
        while (it.next()) |entry| {
            if (entry.value_ptr.* == .string) {
                const k = try self.gpa.dupe(u8, entry.key_ptr.*);
                errdefer self.gpa.free(k);
                const v = try self.gpa.dupe(u8, entry.value_ptr.string);
                try self.storage.put(self.gpa, k, v);
            }
        }
    }

    fn persistStorage(self: *Sidecar) !void {
        Io.Dir.cwd().createDirPath(self.io, self.data_dir) catch {};
        const target = try self.storageFilePath(self.gpa);
        defer self.gpa.free(target);
        const tmp = try std.fmt.allocPrint(self.gpa, "{s}.{d}.tmp", .{ target, currentPid() });
        defer self.gpa.free(tmp);

        var out: std.ArrayList(u8) = .empty;
        defer out.deinit(self.gpa);
        try out.append(self.gpa, '{');
        var it = self.storage.iterator();
        var first = true;
        while (it.next()) |entry| {
            if (!first) try out.append(self.gpa, ',');
            first = false;
            const k_json = try std.json.Stringify.valueAlloc(self.gpa, entry.key_ptr.*, .{});
            defer self.gpa.free(k_json);
            const v_json = try std.json.Stringify.valueAlloc(self.gpa, entry.value_ptr.*, .{});
            defer self.gpa.free(v_json);
            try out.appendSlice(self.gpa, k_json);
            try out.append(self.gpa, ':');
            try out.appendSlice(self.gpa, v_json);
        }
        try out.append(self.gpa, '}');

        const file = try Io.Dir.createFileAbsolute(self.io, tmp, .{ .truncate = true });
        errdefer file.close(self.io);
        try file.writeStreamingAll(self.io, out.items);
        file.close(self.io);
        try Io.Dir.renameAbsolute(tmp, target, self.io);
    }

    fn handleSpawn(self: *Sidecar, id: u32, payload: []const u8) void {
        var parsed = std.json.parseFromSlice(std.json.Value, self.gpa, payload, .{}) catch
            return self.emitErr(id, "invalid spawn json");
        defer parsed.deinit();
        if (parsed.value != .object) return self.emitErr(id, "invalid spawn payload");
        const obj = parsed.value.object;

        const cmd_val = obj.get("command") orelse return self.emitErr(id, "missing command");
        if (cmd_val != .string) return self.emitErr(id, "invalid command");

        var argv: std.ArrayList([]const u8) = .empty;
        defer argv.deinit(self.gpa);
        argv.append(self.gpa, cmd_val.string) catch return self.emitErr(id, "oom");
        if (obj.get("args")) |args_val| {
            if (args_val == .array) {
                for (args_val.array.items) |item| {
                    if (item == .string) {
                        argv.append(self.gpa, item.string) catch return self.emitErr(id, "oom");
                    }
                }
            }
        }

        var cwd_opt: std.process.Child.Cwd = .inherit;
        var custom_env: ?std.process.Environ.Map = null;
        defer if (custom_env) |*m| m.deinit();

        if (obj.get("options")) |opts_val| {
            if (opts_val == .object) {
                if (opts_val.object.get("cwd")) |cwd_val| {
                    if (cwd_val == .string and cwd_val.string.len > 0) {
                        cwd_opt = .{ .path = cwd_val.string };
                    }
                }
                if (opts_val.object.get("env")) |env_val| {
                    if (env_val == .object) {
                        var cloned = self.environ_map.clone(self.gpa) catch
                            return self.emitErr(id, "oom");
                        var eit = env_val.object.iterator();
                        while (eit.next()) |e| {
                            if (e.value_ptr.* == .string) {
                                cloned.put(e.key_ptr.*, e.value_ptr.string) catch {};
                            }
                        }
                        custom_env = cloned;
                    }
                }
            }
        }

        const child = std.process.spawn(self.io, .{
            .argv = argv.items,
            .cwd = cwd_opt,
            .environ_map = if (custom_env) |*m| m else null,
            .stdin = .pipe,
            .stdout = .pipe,
            .stderr = .ignore,
        }) catch |err| return self.emitErr(id, @errorName(err));

        self.proc_seq += 1;
        const proc_id = std.fmt.allocPrint(self.gpa, "proc_{d}", .{self.proc_seq}) catch
            return self.emitErr(id, "oom");

        const managed = self.gpa.create(ManagedProc) catch {
            self.gpa.free(proc_id);
            return self.emitErr(id, "oom");
        };
        managed.* = .{
            .id = proc_id,
            .child = child,
        };

        self.procs_lock.lockUncancelable(self.io);
        self.procs.put(self.gpa, proc_id, managed) catch {
            self.procs_lock.unlock(self.io);
            self.gpa.destroy(managed);
            self.gpa.free(proc_id);
            return self.emitErr(id, "oom");
        };
        self.procs_lock.unlock(self.io);

        const thread = std.Thread.spawn(.{}, procReaderThread, .{ self, managed }) catch {
            return self.emitErr(id, "thread spawn failed");
        };
        thread.detach();

        self.emitFrame(Op.RES_OK_TEXT, id, proc_id);
    }

    fn handleWrite(self: *Sidecar, id: u32, payload: []const u8) void {
        if (payload.len < 2) return self.emitErr(id, "truncated acp.write");
        const pid_len = std.mem.readInt(u16, payload[0..2], .little);
        if (payload.len < 2 + pid_len) return self.emitErr(id, "invalid procId len");
        const proc_id = payload[2 .. 2 + pid_len];
        const bytes = payload[2 + pid_len ..];

        self.procs_lock.lockUncancelable(self.io);
        const maybe_proc = self.procs.get(proc_id);
        if (maybe_proc) |managed| {
            managed.io_lock.lockUncancelable(self.io);
            self.procs_lock.unlock(self.io);
            defer managed.io_lock.unlock(self.io);
            if (managed.child.stdin) |stdin_file| {
                stdin_file.writeStreamingAll(self.io, bytes) catch {};
            }
        } else {
            self.procs_lock.unlock(self.io);
        }
        self.emitOkEmpty(id);
    }

    fn handleKill(self: *Sidecar, id: u32, proc_id: []const u8) void {
        self.procs_lock.lockUncancelable(self.io);
        const maybe_proc = self.procs.get(proc_id);
        if (maybe_proc) |managed| {
            managed.killed.store(true, .release);
            managed.io_lock.lockUncancelable(self.io);
            self.procs_lock.unlock(self.io);
            managed.child.kill(self.io);
            managed.io_lock.unlock(self.io);
        } else {
            self.procs_lock.unlock(self.io);
        }
        self.emitOkEmpty(id);
    }

    fn handleFrame(self: *Sidecar, op: u8, id: u32, payload: []const u8) void {
        switch (op) {
            Op.PING => {
                var out: [12]u8 = undefined;
                std.mem.writeInt(i32, out[0..4], currentPid(), .little);
                std.mem.writeInt(u64, out[4..12], currentRssBytes(), .little);
                self.emitFrame(Op.RES_OK_PING, id, &out);
            },
            Op.STORAGE_GET => {
                self.ensureStorageLoaded() catch {};
                if (self.storage.get(payload)) |val| {
                    self.emitFrame(Op.RES_OK_TEXT, id, val);
                } else {
                    self.emitFrame(Op.RES_OK_NULL, id, &.{});
                }
            },
            Op.STORAGE_SET => {
                if (payload.len < 4) return self.emitErr(id, "truncated storage.set");
                const key_len = std.mem.readInt(u32, payload[0..4], .little);
                if (payload.len < 4 + key_len) return self.emitErr(id, "invalid key len");
                const key = payload[4 .. 4 + key_len];
                const val = payload[4 + key_len ..];

                self.ensureStorageLoaded() catch {};
                const v_copy = self.gpa.dupe(u8, val) catch return self.emitErr(id, "oom");
                if (self.storage.getPtr(key)) |existing| {
                    self.gpa.free(existing.*);
                    existing.* = v_copy;
                } else {
                    const k_copy = self.gpa.dupe(u8, key) catch {
                        self.gpa.free(v_copy);
                        return self.emitErr(id, "oom");
                    };
                    self.storage.put(self.gpa, k_copy, v_copy) catch {
                        self.gpa.free(k_copy);
                        self.gpa.free(v_copy);
                        return self.emitErr(id, "oom");
                    };
                }
                self.persistStorage() catch |err| return self.emitErr(id, @errorName(err));
                self.emitOkEmpty(id);
            },
            Op.STORAGE_REMOVE => {
                self.ensureStorageLoaded() catch {};
                if (self.storage.fetchRemove(payload)) |kv| {
                    self.gpa.free(kv.key);
                    self.gpa.free(kv.value);
                }
                self.persistStorage() catch |err| return self.emitErr(id, @errorName(err));
                self.emitOkEmpty(id);
            },
            Op.ACP_SPAWN => self.handleSpawn(id, payload),
            Op.ACP_WRITE => self.handleWrite(id, payload),
            Op.ACP_KILL => self.handleKill(id, payload),
            else => self.emitErr(id, "unknown op"),
        }
    }

    fn killAll(self: *Sidecar) void {
        self.procs_lock.lockUncancelable(self.io);
        var it = self.procs.valueIterator();
        while (it.next()) |ptr| {
            ptr.*.killed.store(true, .release);
            ptr.*.child.kill(self.io);
        }
        self.procs_lock.unlock(self.io);
    }
};

fn procReaderThread(self: *Sidecar, managed: *ManagedProc) void {
    var buf: [65536]u8 = undefined;
    if (managed.child.stdout) |stdout_file| {
        while (true) {
            const n = stdout_file.readStreaming(self.io, &.{&buf}) catch break;
            if (n == 0) break;
            self.emitAcpData(managed.id, buf[0..n]);
        }
    }
    var exit_code: i32 = 0;
    if (!managed.killed.load(.acquire)) {
        managed.io_lock.lockUncancelable(self.io);
        const term = managed.child.wait(self.io) catch null;
        managed.io_lock.unlock(self.io);
        if (term) |t| {
            exit_code = switch (t) {
                .exited => |c| @intCast(c),
                else => 1,
            };
        }
    }
    self.procs_lock.lockUncancelable(self.io);
    _ = self.procs.remove(managed.id);
    self.procs_lock.unlock(self.io);

    if (!managed.killed.load(.acquire)) {
        self.emitAcpExit(managed.id, exit_code);
    }
    self.gpa.free(managed.id);
    self.gpa.destroy(managed);
}

fn currentPid() i32 {
    return @intCast(std.c.getpid());
}

fn currentRssBytes() u64 {
    if (comptime builtin.os.tag.isDarwin()) {
        var info: std.c.mach_task_basic_info = undefined;
        var count: std.c.mach_msg_type_number_t = std.c.MACH.TASK.BASIC.INFO_COUNT;
        const kr = std.c.task_info(
            std.c.mach_task_self(),
            std.c.MACH.TASK.BASIC.INFO,
            @ptrCast(&info),
            &count,
        );
        if (kr == 0) return info.resident_size;
    }
    return 0;
}

fn readExact(io: Io, file: Io.File, dest: []u8) bool {
    var got: usize = 0;
    while (got < dest.len) {
        const n = file.readStreaming(io, &.{dest[got..]}) catch return false;
        if (n == 0) return false;
        got += n;
    }
    return true;
}

pub fn main(init: std.process.Init) !void {
    const gpa = init.gpa;
    const io = init.io;

    var data_dir: []const u8 = ".chat-sidecar";
    var args_it = try init.minimal.args.iterateAllocator(gpa);
    defer args_it.deinit();
    _ = args_it.skip();
    while (args_it.next()) |arg| {
        if (std.mem.startsWith(u8, arg, "--data-dir=")) {
            const val = arg["--data-dir=".len..];
            if (val.len > 0) data_dir = try init.arena.allocator().dupe(u8, val);
        }
    }

    var sidecar: Sidecar = .{
        .gpa = gpa,
        .io = io,
        .environ_map = init.environ_map,
        .data_dir = data_dir,
    };
    defer sidecar.killAll();

    const stdin = Io.File.stdin();
    var hdr: [HEADER_BYTES]u8 = undefined;
    var stack_payload: [4096]u8 = undefined;

    while (readExact(io, stdin, &hdr)) {
        const payload_len: usize = @intCast(std.mem.readInt(u32, hdr[0..4], .little));
        const op = hdr[4];
        const req_id = std.mem.readInt(u32, hdr[5..9], .little);

        if (payload_len <= stack_payload.len) {
            const slice = stack_payload[0..payload_len];
            if (payload_len > 0 and !readExact(io, stdin, slice)) break;
            sidecar.handleFrame(op, req_id, slice);
        } else {
            const heap_payload = gpa.alloc(u8, payload_len) catch break;
            defer gpa.free(heap_payload);
            if (!readExact(io, stdin, heap_payload)) break;
            sidecar.handleFrame(op, req_id, heap_payload);
        }
    }
}
