# chat-app-final

A cross-platform, composable assistant and agent UI foundation built on **React Native**, **Bun**, **Oxc React Compiler**, **TLA+**, and **Zig**.

Designed to be forked, styled, and stripped down cleanly — the "Electron for assistant UIs" rather than another monolithic chat app.

## Why

Most AI chat and coding-agent products rebuild the same primitives from scratch and ship with scroll-fight, streaming jank, bloated dependencies, and tightly coupled state. This repository separates those concerns into small, tree-shakable, zero-cycle packages so you can keep only the layers you want:

- **One pure state engine (`@chat/core`)** for branching DAG conversations, queued follow-ups, edit-and-fork, replay, side chats, permission/elicitation gates, and `typia`-validated persistence — formally model-checked with `tla-ts` and fuzzed with deterministic simulation testing (DST).
- **Pure headless React bindings (`@chat/react`)** with frame-coalesced `useSyncExternalStore` selectors and zero React Native, markdown, or list dependencies.
- **Cross-platform React Native UI (`@chat/ui`, `@chat/workbench`)** targeting Web, Electron, iOS, and Android with pure `StyleSheet` design tokens, virtualized lists (`@legendapp/list`), leaf-only markdown bifurcation (`@pierre/words` WASM on web, native C `md4c` on iOS/Android), and 100% Oxc React Compiler coverage (0 bailouts).
- **Clean provider & agent boundaries** for OpenAI Responses API / OpenRouter (`@chat/adapter-responses`) and ACP v2 coding agents (`@chat/adapter-acp`).
- **267 KB Zig desktop sidecar (`@chat/host-sidecar`)** speaking a 9-byte length-prefixed binary protocol over stdio for ACP subprocess multiplexing and atomic KV persistence — shared across Electron today and Tauri tomorrow.

---

## Architecture

```text
packages/
  core/               Pure DAG reducer, store, invariants, TLA+ specs, typia persistence (0 internal deps)
  react/              Headless React hooks, frame-coalesced selectors, incremental artifact cache
  adapter-responses/  OpenAI Responses API & OpenRouter SSE adapter (cursor-based parser)
  adapter-acp/        ACP v2 external coding-agent adapter (diffs, plans, terminals, subagents, gates)
  ui/                 React Native components, slots, theme tokens, streaming markdown, ThreadList
  workbench/          Composable 3-pane shell, panel registry, threads sidebar, diffs & browser panels
  native-kernels/     Single Zig C-ABI source -> bun:ffi .dylib (49 KB) + .wasm (3.2 KB)

hosts/
  sidecar/            267 KB Zig binary-framed stdio daemon (ACP process mux + atomic storage) + TS client
  electron/           Thin Electron shell (BrowserWindow, WebContentsView, OS Keychain, SidecarClient)

apps/
  app/                Reference workbench app (Web, Electron, iOS, Android)
  perf/               10,000-message / 100-concurrent-agent web & native iOS benchmark harness

tools/
  llm-simulator/      Deterministic local Responses SSE server (smooth, stutter, split frames, tools, errors)
  pixel-diff/         Lossless PNG + YIQ perceptual diff (accelerated via Zig bun:ffi with JS fallback)
  create-metro-config.cjs   Shared Metro helper wiring @ttsc/metro + Oxc React Compiler

bench/                Performance hill-climbing loop, baselines, and Zig/AOT benchmarks
test/                 Live WebView E2E, mobile/Hermes integrity, and Oxc React Compiler CI audit
```

### Module & Tree-Shaking Discipline

- **Zero barrel files:** Every library package declares `"sideEffects": false` and explicit subpath `exports` (`@chat/core/dag`, `@chat/react/message-hooks`, `@chat/ui/composer`, `@chat/workbench/diffs-panel`, etc.).
- **Strict acyclic layering:** `@chat/core` has zero workspace dependencies; adapters and `@chat/react` depend only on `@chat/core`; `@chat/ui` depends on `@chat/core` + `@chat/react`; `@chat/workbench` sits above `@chat/core` + `@chat/ui`. Zero intra-package cycles and zero cross-package relative imports.
- **Exhaustive unions:** Closed discriminated unions enforce `default: { value satisfies never; }` at compile time.

---

## Measured Performance (Apple M4)

- **Core state dispatch (zero-`Proxy` structural sharing):** `0.14 µs` per streaming delta (`500`-turn conversation), `0.17 ms` per 1,000 appends on a 10,000-message history (`0.086 ms` under Bun AOT).
- **100 concurrent streaming agents (25,000 deltas):** `7.77 ms` (`5.94 ms` under Bun AOT).
- **Oxc React Compiler audit:** `47 / 47` components and hooks compiled (`1,498` memo slots, `0` bailouts) in `~35 ms`.
- **Zig binary-framed desktop sidecar (`267 KB` stripped):**
  - Cold start (OS spawn -> `ping`): `1.50 ms`
  - Idle RSS: `1.53 MiB`
  - `10 MiB` real ACP subprocess stdout pipe (end-to-end): `2.76 ms` (`~3.6 GB/s`)
  - `4.06 MiB` `AppState` JSON `storage.get`: `1.02 ms` (`~4.0 GB/s`)
- **Zig `bun:ffi` YIQ pixel diff (`49 KB` `.dylib`):** `1.47–3.35x` faster than pure JS across `128x128` to `2560x1600` frames (with transparent JS fallback).

---

## Prerequisites

- **Bun** `>= 1.5` (package manager, runtime, test runner, bundler)
- **Zig** `0.17.1` _(optional — only needed to build the native sidecar and FFI/WASM kernels; Electron and `pixel-diff` fall back cleanly to JS/Node when unbuilt)_

---

## Quick Start

```bash
# Install workspace dependencies
bun install

# Run full verification (format, lint, typecheck, Oxc React Compiler audit, tests, TLA+ model check)
bun run verify

# Start the reference web workbench
bun run web
```

### Optional Native Builds

```bash
# Build the 267 KB Zig desktop sidecar + 49 KB bun:ffi / 3.2 KB WASM kernels
bun run build:zig

# Build the Electron main + preload bundles
bun run electron:build

# Compile the standalone AOT LLM simulator binary
bun run build:aot
```

---

## Canonical Commands

| Command                  | Description                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `bun run verify`         | Format check, lint, `typia`/TS typecheck, Oxc React Compiler audit, unit/DST/Zig tests, `tla-ts` model checking |
| `bun run check:compiler` | Verify 100% Oxc React Compiler coverage (0 bailouts) across React/UI/Workbench/Apps                             |
| `bun run verify:tla`     | Run TLC model checking on `packages/core/tla/*.tla.ts` (`1,875` states checked)                                 |
| `bun run export:web`     | Export `apps/app` web bundle via shared Metro + `@ttsc/metro` + Oxc React Compiler                              |
| `bun run test:e2e`       | Live `Bun.WebView` + local SSE simulator E2E test for `apps/app`                                                |
| `bun run test:mobile`    | Mobile portrait (`393x852`) E2E + Hermes native iOS `.hbc` bundle integrity check                               |
| `bun run bench:compare`  | 3-pass performance comparison against recorded baseline (`--ios` for iOS Simulator)                             |
| `bun run bench:zig`      | Holistic boundary-crossing benchmarks for the Zig sidecar, `bun:ffi`, and WASM kernels                          |
| `bun run simulator`      | Run local deterministic Responses API SSE simulator at `http://127.0.0.1:4100/v1/responses`                     |

---

## Building Your Own Client

Import only the layers you need:

1. **Headless / custom renderer** — depend on `@chat/core` + `@chat/react` (`ChatStoreProvider`, `useMessageController`, `useThreadListController`, `useDiffsController`, `useSideChatController`, `useApprovalInbox`, `useTurnPairs`). Zero React Native or markdown dependencies.
2. **Custom-styled React Native app** — add `@chat/ui` (`ThreadList`, `Composer`, `StreamingMarkdown`, `GateCards`, `ThemeProvider`, `slots`) and override tokens or slot renderers.
3. **Full agent IDE / workbench** — add `@chat/workbench` (`WorkbenchShell`, `createPanelRegistry`, `DiffsPanel`, `BrowserPanel`) and `@chat/adapter-acp` + `@chat/host-sidecar`.

See [`AGENTS.md`](./AGENTS.md) for architecture conventions, dependency rules, and verification standards.
