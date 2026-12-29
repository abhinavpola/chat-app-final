# AGENTS.md — `chat-app-final`

## Architectural & Module Design Principles

1. **Deep modules, clear module boundaries, keep files under ~500 lines.**
   - Hide complex protocol, streaming, transport, and state-machine logic behind small, stable interfaces so internal edits do not ripple across callers.
   - Keep source files under 500 lines through DRY abstractions and simplification — not just scattering code. Reuse single-source types (`MessageRole`, `RunnableGraph`, `TurnIds`) and shared primitives (`@chat/core/primitives`) instead of duplicating helpers or inline unions.
   - Avoid shallow pass-through modules and avoid generic noun filenames (`mapper.ts`, `utils.ts`, `helpers.ts`, `manager.ts`) as well as unnecessary invented jargon. Name files concretely for what they do (e.g. `acp-session-updates.ts`, `responses-protocol.ts`, `sse-stream.ts`).
   - Keep React Native `StyleSheet.create(...)` definitions in dedicated `*.styles.ts` files alongside their components.
2. **Avoid barrel files (`index.ts` re-export hubs).**
   - Expose explicit `exports` subpaths in `package.json` (e.g. `@chat/core/types`, `@chat/core/contracts`, `@chat/core/store`, `@chat/core/persistence`) or point `.` directly at a package's single deep entrypoint (e.g. `responses-adapter.ts`, `acp-v2-adapter.ts`).
   - Every package must keep `"sideEffects": false` and tree-shake unused adapters/panels to 0 bytes.
3. **Strict dependency layering:**
   - **Zero feature-to-feature imports.**
   - **Zero domain-to-domain imports.**
   - **No upwards imports, no circular dependencies.**
   - **Shared logic lives at the lowest appropriate layer** (e.g. `@chat/core/types` -> `@chat/core/contracts` -> `@chat/core/dag` -> `@chat/core/reducer` -> `@chat/core/store`).
   - Adapters import only `@chat/core/types` and `@chat/core/contracts`, never `@chat/core/store`, UI, or host packages.
   - App/UI/core packages never import `electron` or `@tauri-apps/api` directly; all OS/host capabilities cross `HostBridge`.
4. **Type safety, derivation & runtime validation:**
   - Enforce **exhaustive `switch` statements** (`default: { value satisfies never; ... }`) on every closed discriminated union.
   - **Derive internal types from a single source of truth** using `Pick`, `Omit`, `Partial`, `Extract`, `Exclude`, `Record<Union, ...>`, indexed access (`T["prop"]`), and intersections (`&`) instead of redefining shapes or adding pass-through aliases.
   - **Avoid unnecessary coupling:** keep external wire schemas (e.g. OpenAI Responses SSE JSON, ACP SDK payloads) and demo/test fixture configs separate from internal domain types so external protocol changes do not couple to app state.
   - Use **`typia`** (`ttsc` + `@ttsc/unplugin/bun-register` / `@ttsc/unplugin/bun` / `@ttsc/metro`) at untrusted wire, persistence, and IPC boundaries for compile-time-generated validation and fast JSON parsing/serialization.
   - Keep `@chat/core/reducer` 100% pure and deterministic (no I/O, timers, `Date.now()`, or side effects) so `tla-ts` formal models and seeded DST fuzzing verify the exact state machine.
5. **ACP target:**
   - Target **ACP v2 only** via `@agentclientprotocol/sdk/experimental/v2/unstable`, using its runtime-validated variant guards (`SessionUpdate.is*`, `ContentBlock.is*`, `ToolCallContent.is*`, etc.).
6. **Cross-platform first, leaf-only bifurcation:**
   - Default to a single cross-platform implementation across Web, Electron, iOS, and Android.
   - Only bifurcate into `.tsx` (web/Electron) vs `.native.tsx` (iOS/Android) when no single library meets the performance bar, and contain the split strictly inside a small leaf component behind a shared props type (e.g. `StreamingMarkdownProps`). Verify Hermes `.hbc` bundles have zero web/WASM leakage.

## UI, UX & Hot-Path Performance Principles

- **Maximum runtime performance is the #1 priority:** External dependencies (e.g. `@pierre/words` WASM, `react-native-enriched-markdown` native C `md4c`) are welcome whenever they meaningfully outperform hand-rolled JS. Bundle size is secondary/correlative, not a hard requirement.
- **Primitives quality benchmark (Diverse-Clones bar):** Judge headless React hooks (`@chat/react/*`, zero RN/UI deps) and React Native primitives/slots (`@chat/ui/primitives`, `@chat/ui/slots`) by how concisely they power visually contrasting clients (`examples/*`) in minimal LoC while closely matching reference pixels across core user stories, with zero duplicated state logic.
- **Fine-grained React state subscriptions:** Bind `@chat/core/store` via `@chat/react/store-hooks` (`useSyncExternalStore` + narrow selectors `useStoreSelector(selector, isEqual?)`). Never subscribe a component to the full `AppState` or whole `Thread` when it only needs a leaf (e.g. a single `MessageNode` or `MessageItem`). Keep ephemeral UI state (composer draft, hover/focus, scroll state, pane drag width) in local component/ref state — never in `ChatStore` per keystroke. Coalesce bursty streaming notifications to animation frames while keeping discrete user actions synchronous.
- **React Compiler:** Enable Oxc React Compiler (`oxc-transform-react`) via the shared `tools/create-metro-config.cjs` helper and enforce 0 bailouts via `bun run check:compiler` so component subtrees and callbacks are memoized automatically at build time without manual `React.memo`/`useCallback` clutter. Keep components compliant with the Rules of React.
- **Keep typing responsive under load:** Never block the composer or main thread on streaming token updates, markdown parsing, or syntax highlighting.
- **Make layout changes smooth and everyday interactions native:** Pure React Native `StyleSheet` + design tokens; zero scroll-fight, zero end-of-stream height jump, frame-1 bottom positioning.
- **Make actions easy to reach and status easy to scan:** Progressive disclosure, restrained visual hierarchy, hairline dividers, no cluttered chrome. Hold visual polish to modern references like `assistant-ui`.
- **Spend fewer resources on work the user can't see:** Virtualize lists and file trees; pause or defer non-visible rendering work.

## Verification, End-to-End Testing & Postmortems

- **Test everything end-to-end in real runtimes:** Typechecking, unit/DST/TLA tests, and static `expo export` are necessary but not sufficient. Verify live rendered UI across desktop (`Bun.WebView`), mobile portrait (`393x852`), Hermes native bundling, and real iOS Simulator (`xcodebuild` + `xcrun simctl`) whenever touching native code or `.native.tsx` files.
- **Inspect rendered screenshots directly** (desktop + mobile) to catch layout overlap, visual roughness, contrast issues, and narrow-viewport wrapping bugs.
- **Use the local LLM Simulator (`tools/llm-simulator`)** for deterministic streaming edge cases (`smooth`, `stutter`, `tools`, `reasoning`, `drop`, split SSE frames, HTTP/stream errors) without requiring API keys.
- **Write a brief blameless postmortem** whenever E2E, mobile, or visual inspection catches a bug that automated tests missed: document the root cause, why existing tests missed it, and add a structural regression test.

### Canonical Commands

- `bun run verify` — format check, lint, `typia`/TS typecheck, Oxc React Compiler audit (`check:compiler`), unit/DST/sidecar/native-kernel tests (`packages` + `tools` + `hosts`), and `tla-ts` model checking.
- `bun run build:zig` — builds the 299 KB Zig desktop ACP/storage sidecar (`hosts/sidecar/zig` → `build/bin/chat-sidecar`) and Zig C-ABI native kernels (`packages/native-kernels` → `build/lib/libchat_kernels.dylib` + `build/wasm/chat_kernels.wasm`).
- `bun run build:aot` — builds the compiled Bun AOT `llm-simulator` binary (`build/bin/llm-simulator`).
- `bun run bench:compare` / `bun run bench:zig` — performance hill-climbing suite under `bench/`.
- `bun run export:web`, `bun run example:openwebui:export`, `bun run example:librechat:export` — Expo web exports (Oxc React Compiler + `@ttsc/metro`).
- `bun run electron:build` — Electron main + preload bundle.
- `bun run test:e2e` — live `Bun.WebView` + `Bun.serve` Simulator E2E for `apps/app`.
- `bun run test:examples` — multi-story `Bun.WebView` E2E for Open WebUI & LibreChat clones.
- `bun run test:clones` — 5-clone E2E + YIQ pixel-diff verification (`cursor-agent`, `perplexity`, `slack-ai`, `codex-inbox`, `arena-spotlight`).
- `bun run test:mobile` — `393x852` mobile portrait E2E + Hermes native iOS `.hbc` bundle integrity check.
- `bun run simulator` — standalone local Responses API SSE simulator (`http://127.0.0.1:4100/v1/responses`).
