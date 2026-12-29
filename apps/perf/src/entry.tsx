import { registerRootComponent } from "expo";
import { useRef, useState, type ComponentRef } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  Text,
  TextInput,
} from "react-native";
import type { ChatAdapter } from "@chat/core/contracts";
import { ChatStore } from "@chat/core/store";
import { makeHistory } from "@chat/llm-simulator/perf-history";
import { useThreadArtifacts } from "@chat/react/agent-primitives";
import { useDiffsController } from "@chat/react/diff-hooks";
import { ChatStoreProvider } from "@chat/react/store-hooks";
import { Composer } from "@chat/ui/composer";
import { ThreadList, type ThreadListHandle } from "@chat/ui/thread-list";
import { styles } from "./entry.styles.ts";

const started = performance.now();
const agents = 100;
const history = makeHistory(5000);
const others = makeHistory(1, agents);
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const paragraph = "### Stream\n\n**Ready** for `review`.\n\n- build\n- test\n\n";
const answer =
  paragraph.repeat(12) +
  "word ".repeat(630) +
  "\n\n### Build finished\n\n- Compiled all modules\n- Checked the **active branch**\n\n" +
  "```ts\nconst result = true;\n```\n\n|Stage|Status|\n|---|---|\n|Build|Passed|\n|Tests|Passed|\n\nEnd of stream.";
const adapter: ChatAdapter = {
  id: "perf",
  name: "Local",
  kind: "llm",
  async *run({ threadId }) {
    const main = threadId === "t0";
    const text = main ? answer : "x".repeat(40);
    const start = performance.now();
    let sent = 0;
    // Catch up to wall time instead of silently reducing the offered load on slow frames.
    while (sent < text.length) {
      await delay(main ? 8 : 100);
      const target = Math.min(
        text.length,
        Math.floor((performance.now() - start) / (main ? 1 : 100)),
      );
      while (sent < target) {
        yield {
          type: "item_upsert",
          upsert: { kind: "text", mode: "append", id: "out", text: text[sent++]! },
        };
      }
    }
    yield { type: "complete", stopReason: "end_turn" };
  },
};
const store = new ChatStore({
  adapters: [adapter],
  initialState: { ...others, threads: { ...others.threads, ...history.threads } },
});

function report(result: Record<string, unknown>) {
  if (Platform.OS === "web") {
    Object.assign(globalThis, { perfResult: result });
  } else {
    void fetch("http://127.0.0.1:41791/result", {
      method: "POST",
      body: JSON.stringify(result),
    });
  }
}

async function profile(list: ThreadListHandle, input: ComponentRef<typeof TextInput>) {
  const readyMs = performance.now() - started;
  await delay(250);
  const initial = list.getState().end;
  const gaps: number[] = [];
  let buffered = 0;
  let ticks: number;
  const keyboardTiming: { keyboardMs: number | null } = { keyboardMs: null };
  let focusedAt = 0;
  const keyboard = Keyboard.addListener("keyboardDidShow", () => {
    keyboardTiming.keyboardMs = performance.now() - focusedAt;
  });
  let previous = performance.now();
  function frame() {
    const now = performance.now();
    gaps.push(now - previous);
    previous = now;
    const s = list.getState();
    buffered = Math.max(buffered, s.endBuffered - s.startBuffered + 1);
    ticks = requestAnimationFrame(frame);
  }
  ticks = requestAnimationFrame(frame);
  let completed = 0;
  const unsubscribe = store.subscribe((_, event) => {
    if (event.type === "RUN_COMPLETE") completed++;
  });
  const start = performance.now();
  for (const threadId of store.getState().threadOrder) {
    store.dispatch({
      type: "MESSAGE_SUBMIT",
      threadId,
      text: "Check the build",
      userNodeId: "user",
      assistantNodeId: "assistant",
      queueItemId: "q",
      runId: `run-${threadId}`,
      now: Date.now(),
    });
  }
  await delay(300);
  focusedAt = performance.now();
  input.focus();
  await delay(850);
  const focused = input.isFocused();
  if (Platform.OS !== "web") input.blur();
  await delay(400);
  await list.scrollToIndex({ index: 5000, animated: false });
  await delay(400);
  const mid = list.getState();
  const anchor = mid.start;
  const offset = mid.scroll;
  await delay(650);
  const drift = Math.abs(list.getState().scroll - offset);
  await list.scrollToEnd({ animated: false });
  while (completed < agents && performance.now() - start < 12000) await delay(16);
  const duration = performance.now() - start;
  await delay(350);
  cancelAnimationFrame(ticks);
  keyboard.remove();
  unsubscribe();
  const end = list.getState();
  gaps.sort((a, b) => a - b);
  const correct = Object.values(store.getState().threads).every((t) => {
    const item = t.nodes["assistant"]?.items["out"];
    return item?.kind === "text" && item.text === (t.id === "t0" ? answer : "x".repeat(40));
  });
  return {
    workload: `list-${Platform.OS}`,
    readyMs,
    duration,
    completed,
    correct,
    initial,
    anchor,
    drift,
    end: end.end,
    bottomGap: end.distanceFromEnd,
    buffered,
    focused,
    ...keyboardTiming,
    hermes: "HermesInternal" in globalThis,
    fabric: "nativeFabricUIManager" in globalThis,
    frames: gaps.length,
    frameP95Ms: gaps[Math.ceil(gaps.length * 0.95) - 1],
    worstFrameMs: gaps.at(-1),
    slowFrames: gaps.filter((x) => x > 25).length,
    visibleDeltas: answer.length,
    backgroundDeltas: (agents - 1) * 40,
  };
}

export type Profile = Awaited<ReturnType<typeof profile>>;

function Scenario() {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const list = useRef<ThreadListHandle>(null);
  const running = useRef(false);
  const [status, setStatus] = useState("10,000 messages / 100 streams");
  const artifacts = useThreadArtifacts("t0");
  const { diffs } = useDiffsController("t0");
  const start = () => {
    if (running.current) return;
    running.current = true;
    void profile(list.current!, input.current!)
      .then((result) => {
        setStatus(`${result.completed} runs / ${result.frames} frames`);
        report(result);
      })
      .catch((error) => report({ error: String(error) }));
  };
  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Text style={styles.label}>
          {status} / {artifacts.plans.length} plans / {diffs.length} diffs
        </Text>
        <ThreadList threadId="t0" ref={list} onReady={start} />
        <Composer threadId="t0" inputRef={input} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Benchmark() {
  return (
    <ChatStoreProvider store={store}>
      <Scenario />
    </ChatStoreProvider>
  );
}

registerRootComponent(Benchmark);
