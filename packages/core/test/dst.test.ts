import { describe, expect, test } from "bun:test";
import { getActivePath, getSiblingInfo } from "../src/dag.ts";
import { checkAppInvariants } from "../src/invariants.ts";
import { createInitialState, reduce, replayEvents } from "../src/reducer.ts";
import type { AppEvent } from "../src/events.ts";
import type { AppState } from "../src/types.ts";

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T | undefined {
  if (list.length === 0) return undefined;
  return list[Math.floor(rng() * list.length)];
}

describe("Deterministic Simulation Testing (DST) for @chat/core reducer", () => {
  test("200 adversarial seeded runs x 250 events satisfy every safety invariant and replay identically", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = makeRng(seed);
      let state: AppState = createInitialState();
      const log: AppEvent[] = [];
      let idCounter = 0;
      const nextId = (prefix: string) => `${prefix}_${++idCounter}`;

      const apply = (event: AppEvent) => {
        const before = state;
        const result = reduce(state, event);
        state = result.state;
        log.push(event);

        // Enforce queue-drain barrier on every step
        if (event.type === "RUN_COMPLETE") {
          const prevThread = before.threads[event.threadId];
          const drained = result.effects.some((e) => e.type === "START_RUN");
          if (prevThread !== undefined && prevThread.pendingGateOrder.length > 0) {
            expect(drained).toBe(false);
          }
          if (event.stopReason === "cancelled" || prevThread?.run.status === "cancelling") {
            expect(drained).toBe(false);
          }
        }

        // Enforce stale-run upsert rejection
        if (event.type === "RUN_ITEM_UPSERT") {
          const prevThread = before.threads[event.threadId];
          const valid =
            prevThread !== undefined &&
            prevThread.run.status === "running" &&
            prevThread.run.runId === event.runId;
          if (!valid) {
            expect(result.state).toBe(before);
          }
        }

        const violations = checkAppInvariants(state);
        if (violations.length > 0) {
          throw new Error(
            `Seed ${seed} step ${log.length} (${event.type}) violated invariants: ${JSON.stringify(violations)}`,
          );
        }
      };

      // Boot with 1 initial thread
      apply({
        type: "THREAD_CREATE",
        threadId: nextId("t"),
        title: "Initial",
        adapterId: "responses",
        modelId: "gpt-5",
        now: 1,
      });

      const knownRunIds: string[] = [];

      for (let step = 2; step <= 250; step++) {
        const roll = rng();
        const threadId = pick(rng, state.threadOrder);

        if (threadId === undefined || roll < 0.04) {
          apply({
            type: "THREAD_CREATE",
            threadId: nextId("t"),
            title: `Thread ${step}`,
            adapterId: rng() < 0.5 ? "responses" : "acp",
            modelId: "model",
            now: step,
          });
          continue;
        }

        const thread = state.threads[threadId];
        if (thread === undefined) continue;

        if (roll < 0.07 && state.threadOrder.length > 1) {
          apply({ type: "THREAD_DELETE", threadId });
        } else if (roll < 0.1) {
          apply({ type: "THREAD_SELECT", threadId });
        } else if (roll < 0.24) {
          const runId = nextId("r");
          knownRunIds.push(runId);
          apply({
            type: "MESSAGE_SUBMIT",
            threadId,
            text: `hello ${step}`,
            userNodeId: nextId("u"),
            assistantNodeId: nextId("a"),
            runId,
            queueItemId: nextId("q"),
            now: step,
          });
        } else if (roll < 0.42) {
          // Mix active runId and stale runIds to hammer cancellation/stale chunk rejection
          const useActive = thread.run.status !== "idle" && rng() < 0.7;
          const runId = useActive ? thread.run.runId : (pick(rng, knownRunIds) ?? "stale_run");
          const itemRoll = rng();
          const upsert =
            itemRoll < 0.4
              ? ({ kind: "text", id: "txt_1", mode: "append", text: `tok${step} ` } as const)
              : itemRoll < 0.6
                ? ({
                    kind: "reasoning",
                    id: "rsn_1",
                    mode: "append",
                    text: "thinking...",
                    status: "streaming",
                  } as const)
                : itemRoll < 0.8
                  ? ({
                      kind: "tool_call",
                      id: "tc_1",
                      title: "Read file",
                      status: "in_progress",
                      outputDelta: "line\n",
                      cancellable: true,
                    } as const)
                  : ({
                      kind: "plan",
                      id: "plan_1",
                      remove: rng() < 0.3,
                      format: "items",
                      entries: [
                        { id: "p1", content: "Step 1", status: "in_progress", priority: "high" },
                      ],
                    } as const);

          apply({
            type: "RUN_ITEM_UPSERT",
            threadId,
            runId,
            upsert,
            externalMessageId: `ext_${step}`,
            now: step,
          });
        } else if (roll < 0.5) {
          apply({ type: "RUN_STOP", threadId, now: step });
        } else if (roll < 0.62) {
          const runId =
            thread.run.status !== "idle" && rng() < 0.8
              ? thread.run.runId
              : (pick(rng, knownRunIds) ?? "stale_run");
          const nextRunId = nextId("r");
          knownRunIds.push(nextRunId);
          apply({
            type: "RUN_COMPLETE",
            threadId,
            runId,
            stopReason: rng() < 0.25 ? "cancelled" : "end_turn",
            nextIds: {
              userNodeId: nextId("u"),
              assistantNodeId: nextId("a"),
              runId: nextRunId,
            },
            now: step,
          });
        } else if (roll < 0.67) {
          const runId = thread.run.status !== "idle" ? thread.run.runId : "stale_run";
          apply({
            type: "RUN_ERROR",
            threadId,
            runId,
            message: "simulated network error",
            now: step,
          });
        } else if (roll < 0.72) {
          apply({
            type: "GATE_OPEN",
            threadId,
            gate: {
              kind: "permission",
              id: nextId("g"),
              sessionId: "s1",
              title: "Run bash",
              description: "ls -la",
              options: [
                { id: "allow", label: "Allow", kind: "allow_once" },
                { id: "deny", label: "Deny", kind: "reject_once" },
              ],
              background: false,
            },
          });
        } else if (roll < 0.78) {
          const gateId = pick(rng, thread.pendingGateOrder);
          if (gateId !== undefined) {
            const nextRunId = nextId("r");
            knownRunIds.push(nextRunId);
            if (rng() < 0.7) {
              apply({
                type: "GATE_RESOLVE",
                threadId,
                gateId,
                resolution: { kind: "permission", outcome: "selected", optionId: "allow" },
                nextIds: {
                  userNodeId: nextId("u"),
                  assistantNodeId: nextId("a"),
                  runId: nextRunId,
                },
                now: step,
              });
            } else {
              apply({
                type: "GATE_CANCELLED_BY_AGENT",
                threadId,
                gateId,
                nextIds: {
                  userNodeId: nextId("u"),
                  assistantNodeId: nextId("a"),
                  runId: nextRunId,
                },
                now: step,
              });
            }
          }
        } else if (roll < 0.84) {
          const userNodes = Object.values(thread.nodes).filter((n) => n.role === "user");
          const target = pick(rng, userNodes);
          if (target !== undefined) {
            const runId = nextId("r");
            knownRunIds.push(runId);
            apply({
              type: "MESSAGE_EDIT_AND_FORK",
              threadId,
              targetNodeId: target.id,
              newText: `edited ${step}`,
              newUserNodeId: nextId("u"),
              assistantNodeId: nextId("a"),
              runId,
              now: step,
            });
          }
        } else if (roll < 0.89) {
          const nodes = Object.values(thread.nodes);
          const target = pick(rng, nodes);
          if (target !== undefined) {
            const runId = nextId("r");
            knownRunIds.push(runId);
            apply({
              type: "MESSAGE_REPLAY",
              threadId,
              targetNodeId: target.id,
              assistantNodeId: nextId("a"),
              runId,
              now: step,
            });
          }
        } else if (roll < 0.93) {
          const nodes = Object.values(thread.nodes);
          const target = pick(rng, nodes);
          if (target !== undefined) {
            apply({
              type: "BRANCH_SWITCH",
              threadId,
              parentId: target.parentId,
              childId: target.id,
            });
          }
        } else if (roll < 0.96) {
          const qItem = pick(rng, thread.queue);
          if (qItem !== undefined) {
            if (rng() < 0.5) {
              apply({ type: "QUEUE_EDIT", threadId, queueItemId: qItem.id, text: `q_ed_${step}` });
            } else {
              apply({ type: "QUEUE_REMOVE", threadId, queueItemId: qItem.id });
            }
          }
        } else {
          // Side chat actions
          const nodes = Object.values(thread.nodes);
          const anchor = pick(rng, nodes);
          const existingScId = pick(rng, thread.sideChatIds);
          if (existingScId !== undefined && rng() < 0.7) {
            const sc = state.sideChats[existingScId];
            if (sc !== undefined) {
              if (sc.run.status === "idle") {
                apply({
                  type: "SIDE_CHAT_SUBMIT",
                  sideChatId: sc.id,
                  text: `side ${step}`,
                  userNodeId: nextId("su"),
                  assistantNodeId: nextId("sa"),
                  runId: nextId("sr"),
                  now: step,
                });
              } else if (rng() < 0.4) {
                apply({
                  type: "SIDE_CHAT_UPSERT",
                  sideChatId: sc.id,
                  runId: sc.run.runId,
                  upsert: { kind: "text", id: "stxt", mode: "append", text: "side chunk" },
                  now: step,
                });
              } else if (rng() < 0.65) {
                apply({ type: "SIDE_CHAT_STOP", sideChatId: sc.id, now: step });
              } else {
                apply({
                  type: "SIDE_CHAT_COMPLETE",
                  sideChatId: sc.id,
                  runId: sc.run.runId,
                  stopReason: "end_turn",
                  now: step,
                });
              }
            }
          } else if (anchor !== undefined) {
            apply({
              type: "SIDE_CHAT_OPEN",
              threadId,
              sideChatId: nextId("sc"),
              anchorNodeId: anchor.id,
              anchorQuote: "quoted snippet",
              now: step,
            });
          }
        }
      }

      // Replay determinism check
      expect(replayEvents(log)).toEqual(state);
    }
  });

  test("branching: edit-and-fork and replay preserve sibling branches untouched", () => {
    let state = createInitialState();
    state = reduce(state, {
      type: "THREAD_CREATE",
      threadId: "t1",
      title: "Branching",
      adapterId: "responses",
      modelId: "gpt-5",
      now: 1,
    }).state;

    state = reduce(state, {
      type: "MESSAGE_SUBMIT",
      threadId: "t1",
      text: "Original prompt",
      userNodeId: "u1",
      assistantNodeId: "a1",
      runId: "r1",
      queueItemId: "q1",
      now: 2,
    }).state;

    state = reduce(state, {
      type: "RUN_ITEM_UPSERT",
      threadId: "t1",
      runId: "r1",
      upsert: { kind: "text", id: "txt", mode: "append", text: "First reply" },
      now: 3,
    }).state;

    state = reduce(state, {
      type: "RUN_COMPLETE",
      threadId: "t1",
      runId: "r1",
      stopReason: "end_turn",
      now: 4,
    }).state;

    // Replay assistant reply -> creates sibling a2 under u1
    state = reduce(state, {
      type: "MESSAGE_REPLAY",
      threadId: "t1",
      targetNodeId: "a1",
      assistantNodeId: "a2",
      runId: "r2",
      now: 5,
    }).state;

    state = reduce(state, {
      type: "RUN_ITEM_UPSERT",
      threadId: "t1",
      runId: "r2",
      upsert: { kind: "text", id: "txt", mode: "append", text: "Second reply" },
      now: 6,
    }).state;

    state = reduce(state, {
      type: "RUN_COMPLETE",
      threadId: "t1",
      runId: "r2",
      stopReason: "end_turn",
      now: 7,
    }).state;

    let thread = state.threads["t1"]!;
    expect(getSiblingInfo(thread, "a2")).toEqual({
      index: 1,
      total: 2,
      siblingIds: ["a1", "a2"],
    });
    expect(getActivePath(thread).map((n) => n.id)).toEqual(["u1", "a2"]);

    // Edit & fork u1 -> creates sibling root u2 + a3, leaves u1 -> a1/a2 intact
    state = reduce(state, {
      type: "MESSAGE_EDIT_AND_FORK",
      threadId: "t1",
      targetNodeId: "u1",
      newText: "Forked prompt",
      newUserNodeId: "u2",
      assistantNodeId: "a3",
      runId: "r3",
      now: 8,
    }).state;

    thread = state.threads["t1"]!;
    expect(getActivePath(thread).map((n) => n.id)).toEqual(["u2", "a3"]);
    expect(getSiblingInfo(thread, "u2")?.total).toBe(2);

    // Switch back to u1 -> restores u1 -> a2 branch
    state = reduce(state, {
      type: "BRANCH_SWITCH",
      threadId: "t1",
      parentId: null,
      childId: "u1",
    }).state;

    thread = state.threads["t1"]!;
    expect(getActivePath(thread).map((n) => n.id)).toEqual(["u1", "a2"]);
    expect(checkAppInvariants(state)).toEqual([]);
  });
});
