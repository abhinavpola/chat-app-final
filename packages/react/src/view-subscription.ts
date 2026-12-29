import type { ChatStore } from "@chat/core/store";

// Coalesce before selector fan-out. Non-React subscribers still see every delta.
export function createViewSubscription(
  store: ChatStore,
  frames: Pick<
    typeof globalThis,
    "requestAnimationFrame" | "cancelAnimationFrame"
  > | null = typeof requestAnimationFrame === "function" &&
  typeof cancelAnimationFrame === "function"
    ? globalThis
    : null,
) {
  const listeners = new Set<() => void>();
  let unsubscribe: (() => void) | undefined;
  let frame: number | null = null;

  function flush() {
    frame = null;
    for (const notify of listeners) notify();
  }

  function cancelPending() {
    if (frame !== null) {
      frames?.cancelAnimationFrame(frame);
      frame = null;
    }
  }

  return (notify: () => void) => {
    listeners.add(notify);
    unsubscribe ??= store.subscribe((_, event) => {
      if (
        (event.type === "RUN_ITEM_UPSERT" || event.type === "SIDE_CHAT_UPSERT") &&
        frames !== null
      ) {
        frame ??= frames.requestAnimationFrame(flush);
      } else {
        cancelPending();
        flush();
      }
    });
    return () => {
      listeners.delete(notify);
      if (listeners.size === 0) {
        cancelPending();
        unsubscribe?.();
        unsubscribe = undefined;
      }
    };
  };
}
