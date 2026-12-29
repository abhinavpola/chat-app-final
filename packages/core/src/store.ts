import type { ChatAdapter } from "./contracts.ts";
import { getActivePath, getPathToNode } from "./dag.ts";
import type { AppEvent, Effect } from "./events.ts";
import { createInitialState, reduce } from "./reducer.ts";
import type { AppState, RunId } from "./types.ts";
import { createId as defaultCreateId } from "./primitives.ts";

export type StoreListener = (state: AppState, event: AppEvent) => void;

export type ChatStoreOptions = {
  readonly initialState?: AppState;
  readonly adapters?: readonly ChatAdapter[];
  readonly createId?: () => string;
  readonly now?: () => number;
};

export class ChatStore {
  private state: AppState;
  private readonly listeners = new Set<StoreListener>();
  private readonly adapters = new Map<string, ChatAdapter>();
  private readonly activeAborts = new Map<RunId, AbortController>();
  private readonly createId: () => string;
  private readonly now: () => number;

  constructor(options: ChatStoreOptions = {}) {
    this.state = options.initialState ?? createInitialState();
    this.createId = options.createId ?? defaultCreateId;
    this.now = options.now ?? (() => Date.now());
    for (const adapter of options.adapters ?? []) {
      this.adapters.set(adapter.id, adapter);
    }
  }

  getState(): AppState {
    return this.state;
  }

  registerAdapter(adapter: ChatAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispatch(event: AppEvent): AppState {
    const result = reduce(this.state, event);
    if (result.state !== this.state) {
      this.state = result.state;
      for (const listener of this.listeners) {
        listener(this.state, event);
      }
    }
    for (const effect of result.effects) {
      this.runEffect(effect);
    }
    return this.state;
  }

  private nextRunIds(): { userNodeId: string; assistantNodeId: string; runId: string } {
    return {
      userNodeId: this.createId(),
      assistantNodeId: this.createId(),
      runId: this.createId(),
    };
  }

  private runEffect(effect: Effect): void {
    switch (effect.type) {
      case "ABORT_RUN":
      case "ABORT_SIDE_CHAT_RUN": {
        const controller = this.activeAborts.get(effect.runId);
        if (controller !== undefined) {
          controller.abort();
          this.activeAborts.delete(effect.runId);
        }
        break;
      }

      case "ANSWER_GATE": {
        const thread = this.state.threads[effect.threadId];
        const adapter = thread !== undefined ? this.adapters.get(thread.adapterId) : undefined;
        if (adapter?.answerGate !== undefined) {
          void adapter.answerGate(effect.threadId, effect.gateId, effect.resolution);
        }
        break;
      }

      case "START_RUN": {
        void this.executeThreadRun(effect.threadId, effect.runId, effect.userNodeId);
        break;
      }

      case "START_SIDE_CHAT_RUN": {
        void this.executeSideChatRun(
          effect.sideChatId,
          effect.threadId,
          effect.anchorNodeId,
          effect.runId,
        );
        break;
      }

      default: {
        effect satisfies never;
        break;
      }
    }
  }

  private async executeThreadRun(
    threadId: string,
    runId: RunId,
    userNodeId: string,
  ): Promise<void> {
    const thread = this.state.threads[threadId];
    if (thread === undefined) {
      return;
    }
    const adapter = this.adapters.get(thread.adapterId);
    if (adapter === undefined) {
      this.dispatch({
        type: "RUN_ERROR",
        threadId,
        runId,
        message: `Adapter not registered: ${thread.adapterId}`,
        now: this.now(),
      });
      return;
    }

    const controller = new AbortController();
    this.activeAborts.set(runId, controller);
    const messages = getPathToNode(thread, userNodeId);

    try {
      let completed = false;
      for await (const ev of adapter.run({
        threadId,
        runId,
        modelId: thread.modelId,
        externalSessionId: thread.externalSessionId,
        messages,
        signal: controller.signal,
      })) {
        switch (ev.type) {
          case "item_upsert":
            this.dispatch({
              type: "RUN_ITEM_UPSERT",
              threadId,
              runId,
              upsert: ev.upsert,
              externalMessageId: ev.externalMessageId,
              now: this.now(),
            });
            break;
          case "session_id":
            this.dispatch({
              type: "THREAD_SET_EXTERNAL_SESSION",
              threadId,
              externalSessionId: ev.externalSessionId,
            });
            break;
          case "usage":
            this.dispatch({
              type: "USAGE_PATCH",
              threadId,
              usedTokens: ev.usedTokens,
              contextSize: ev.contextSize,
              costUsd: ev.costUsd,
            });
            break;
          case "gate_open":
            this.dispatch({ type: "GATE_OPEN", threadId, gate: ev.gate });
            break;
          case "gate_cancelled":
            this.dispatch({
              type: "GATE_CANCELLED_BY_AGENT",
              threadId,
              gateId: ev.gateId,
              nextIds: this.nextRunIds(),
              now: this.now(),
            });
            break;
          case "panel_open":
            this.dispatch({ type: "PANEL_OPEN", panelId: ev.panelId, payload: ev.payload });
            break;
          case "complete":
            completed = true;
            this.dispatch({
              type: "RUN_COMPLETE",
              threadId,
              runId,
              stopReason: ev.stopReason,
              nextIds: this.nextRunIds(),
              now: this.now(),
            });
            break;
          case "error":
            completed = true;
            this.dispatch({
              type: "RUN_ERROR",
              threadId,
              runId,
              message: ev.message,
              now: this.now(),
            });
            break;
          default: {
            ev satisfies never;
            break;
          }
        }
      }

      if (!completed) {
        this.dispatch({
          type: "RUN_COMPLETE",
          threadId,
          runId,
          stopReason: controller.signal.aborted ? "cancelled" : "end_turn",
          nextIds: this.nextRunIds(),
          now: this.now(),
        });
      }
    } catch (err) {
      if (controller.signal.aborted) {
        this.dispatch({
          type: "RUN_COMPLETE",
          threadId,
          runId,
          stopReason: "cancelled",
          now: this.now(),
        });
      } else {
        this.dispatch({
          type: "RUN_ERROR",
          threadId,
          runId,
          message: err instanceof Error ? err.message : String(err),
          now: this.now(),
        });
      }
    } finally {
      this.activeAborts.delete(runId);
    }
  }

  private async executeSideChatRun(
    sideChatId: string,
    threadId: string,
    anchorNodeId: string,
    runId: RunId,
  ): Promise<void> {
    const thread = this.state.threads[threadId];
    const sideChat = this.state.sideChats[sideChatId];
    if (thread === undefined || sideChat === undefined) {
      return;
    }
    const adapter = this.adapters.get(thread.adapterId);
    if (adapter === undefined) {
      this.dispatch({
        type: "SIDE_CHAT_COMPLETE",
        sideChatId,
        runId,
        stopReason: "error",
        errorMessage: `Adapter not registered: ${thread.adapterId}`,
        now: this.now(),
      });
      return;
    }

    const controller = new AbortController();
    this.activeAborts.set(runId, controller);

    const anchorContext = getPathToNode(thread, anchorNodeId);
    const sidePath = getActivePath(sideChat).filter((n) => n.status !== "streaming");
    const messages = [...anchorContext, ...sidePath];
    const systemPrompt =
      sideChat.anchorQuote !== null
        ? `Side conversation focused on the excerpt: "${sideChat.anchorQuote}". Keep answers concise and scoped to this excerpt.`
        : "Side conversation branched from an earlier message. Keep answers concise and focused.";

    try {
      let completed = false;
      for await (const ev of adapter.run({
        threadId,
        runId,
        modelId: thread.modelId,
        externalSessionId: null,
        messages,
        signal: controller.signal,
        systemPrompt,
      })) {
        if (ev.type === "item_upsert") {
          this.dispatch({
            type: "SIDE_CHAT_UPSERT",
            sideChatId,
            runId,
            upsert: ev.upsert,
            now: this.now(),
          });
        } else if (ev.type === "complete") {
          completed = true;
          this.dispatch({
            type: "SIDE_CHAT_COMPLETE",
            sideChatId,
            runId,
            stopReason: ev.stopReason === "cancelled" ? "cancelled" : "end_turn",
            now: this.now(),
          });
        } else if (ev.type === "error") {
          completed = true;
          this.dispatch({
            type: "SIDE_CHAT_COMPLETE",
            sideChatId,
            runId,
            stopReason: "error",
            errorMessage: ev.message,
            now: this.now(),
          });
        }
      }

      if (!completed) {
        this.dispatch({
          type: "SIDE_CHAT_COMPLETE",
          sideChatId,
          runId,
          stopReason: controller.signal.aborted ? "cancelled" : "end_turn",
          now: this.now(),
        });
      }
    } catch (err) {
      this.dispatch({
        type: "SIDE_CHAT_COMPLETE",
        sideChatId,
        runId,
        stopReason: controller.signal.aborted ? "cancelled" : "error",
        errorMessage: err instanceof Error ? err.message : String(err),
        now: this.now(),
      });
    } finally {
      this.activeAborts.delete(runId);
    }
  }
}
