# Performance loop

Run on an otherwise idle machine. Compare the same hardware, Bun version, viewport and
display refresh rate. Do not run exports, tests or other benchmarks concurrently.

1. Run `bun run bench:baseline` before editing, optionally with `--ios`. This runs
   verification, fresh web exports and workbench E2E before three serial performance
   passes. No provider keys are needed.
2. Pick one bottleneck and change one thing. Use `bun run bench:core`, `bench:stress`,
   `bench:web`, `bench:list` or `bench:ios` for a quick check.
3. Run `bun run bench:compare` with the same flags. Review slow frames and memory as
   well as the medians. Keep only repeatable improvements without regressions. Rebuild
   affected examples before running their E2E suites.
4. Use `BENCH_NAME=next` on both commands to start a new comparison after a win.
   Reports are under `build/perf/<name>/`. Baselines are never overwritten. The runner
   does not change source, create commits or revert work.

The comparison fails on correctness errors or a median regression above both 20% and
the noise floor (2 ms for web/frame timings and list duration, 0.0005 for other metrics).
Worst frames, p90 batches, GC, process allocator, keyboard timing and peak Bun footprint
are diagnostics rather than acceptance gates. These are local heuristics, not device SLAs.

The iOS command needs Xcode, CocoaPods and a booted simulator. Set `SIMULATOR_UDID`
if several are running. It generates the isolated `ChatPerf` project if missing, builds
Release, installs and launches `com.chatapp.perf`, and receives the report on loopback
port 41791. Screenshots: `apps/perf/build/list-ios.png` and `apps/perf/dist/list.png`.

## What the numbers mean

- Core: 10, 100 and 500 linear turns (user prompts and assistant nodes, last run open).
  Each metric uses three warmup batches and eleven timed batches of at least 12 ms.
  Row lookup includes one real append, the active path and sibling selection for every
  row on that new snapshot. Deserialization includes schema and invariant checks.
- Web: 1280x820 workbench, one warmup response, then short and long histories. Each
  group sends five unpaced bursts and three paced streams through the local simulator.
  Measured responses use the same seed, eight paragraphs, a table, code, and four
  characters per SSE delta. The thread grows by one turn per sample.
- Elapsed time is Enter to the first animation frame observing an idle composer.
  Frame gaps are callback intervals, not GPU paint times. The paced typing probe measures
  from a scheduled deadline through synthetic input to the next frame, including
  scheduling delay. It is not a hardware input latency measurement.
- Stress: seven rounds of 1,000 text appends and 30 append-plus-artifact reads against
  10,000 messages. `retainedMiB` is the change in live JS heap after forced collections,
  including retained answer text. `allocatorMiB` is cumulative process allocation traffic
  from Bun's allocator when available, not live heap or JS-only allocations. Forced GC is
  timed separately. The 10/50/100-agent cases use concurrent in-process async adapters,
  250 deltas each; they check final content and visible-thread identity.
- List: the same production thread list, composer, markdown and artifact hooks on WebView
  and iOS. A seeded 10,000-message history receives 1,000 single-character deltas/s
  (wall-clock target, in batches), with 99 background streams at 10/s each. This isolates
  rendering from network behavior; `bench:web` separately exercises real HTTP SSE.
  The scenario focuses the input, seeks to row 5,000, measures drift while reading, and
  returns to the live tail. Web also types and verifies a draft and counts mounted markdown
  elements. iOS measures focus to keyboard notification when available, JS animation
  frames, buffered range and sampled simulator process RSS, not GPU frames or device RAM.

Long runs use a read-only single-node overlay above 64 nodes. `nodes[id]`, enumeration,
JSON and the core persistence codec work during streaming. A JS Proxy cannot be passed
to `structuredClone` directly; use the persistence codec for a transferable snapshot.
Completion, cancellation and replay restore ordinary records.

## Large-history pass (Apple M4, Bun 1.5.1, iPhone 17 Pro simulator / iOS 26.1)

The original 10,000-message append workload took 239 ms for 1,000 updates. The
single-node overlay brought that to 0.21 ms. Applying it to short threads too made
the 100-agent workload slower, so short threads still use object spread. The last
comparison avoided proxy lookups for sibling metadata; 500-turn path and sibling
selection fell from 0.097 to 0.067 ms. These are isolated CPU timings, not paint times.

Three passes with the final candidate completed every stream. Web mounted at most
14 markdown rows. Median p95 JS frame gaps were 18 ms on web and 16.8 ms on iOS;
the slowest individual frames were 38 and 28.7 ms. Reading-position drift was zero.
The Bun stress process retained 0.57 MiB above its starting heap after seven rounds;
this includes the growing message and does not establish a long-term memory bound.

Two native-only issues surfaced during setup. Expo's template generated an obsolete
bridge override that a Hermes export cannot compile-check; the benchmark's config
plugin removes it and `bench:ios` builds the actual Swift target. The initial report
schema inferred keyboard time as null because the listener updates it asynchronously.
Web never fired that event. The explicit nullable timing field accepts both a measured
notification and hardware-keyboard runs with no event; the host validates every report.

## First pass (Apple M4, Bun 1.5.1, 60 Hz)

| Workload                                    |    Before |    After |
| ------------------------------------------- | --------: | -------: |
| Burst median starting at 80 turns           |    415 ms |    20 ms |
| Paced frame p95 starting at 85 turns        |     17 ms |    17 ms |
| Paced typing probe p95 starting at 85 turns |     21 ms |    21 ms |
| 500 turns: append + path + sibling lookups  | 14.756 ms | 0.154 ms |
| 500 turns: deserialize + validate           | 37.092 ms | 0.499 ms |

Indexing children per snapshot reduced the long burst to 54 ms. Coalescing before
selector evaluation reduced it to 20 ms in two runs. Validation separately stopped
walking previously verified ancestor chains. These are local observations, not CI limits.
