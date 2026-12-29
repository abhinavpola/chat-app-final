import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { ChatStore } from "@chat/core/store";
import type { AppState } from "@chat/core/types";
import { createViewSubscription } from "./view-subscription.ts";

const ChatStoreContext = createContext<{
  store: ChatStore;
  subscribe: ReturnType<typeof createViewSubscription>;
} | null>(null);

export function ChatStoreProvider({
  store,
  children,
}: {
  readonly store: ChatStore;
  readonly children: ReactNode;
}) {
  const value = useMemo(() => ({ store, subscribe: createViewSubscription(store) }), [store]);
  return <ChatStoreContext.Provider value={value}>{children}</ChatStoreContext.Provider>;
}

function useStoreContext() {
  const context = useContext(ChatStoreContext);
  if (context === null) {
    throw new Error("useChatStore must be used inside <ChatStoreProvider>");
  }
  return context;
}

export function useChatStore(): ChatStore {
  return useStoreContext().store;
}

export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) {
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(b, key) ||
      !Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    ) {
      return false;
    }
  }
  return true;
}

export function useStoreSelector<T>(
  selector: (state: AppState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const { store, subscribe } = useStoreContext();

  const cachedRef = useRef<{
    initialized: boolean;
    state: AppState | null;
    selector: ((state: AppState) => T) | null;
    value: T;
  }>({
    initialized: false,
    state: null,
    selector: null,
    value: undefined as T,
  });

  const getSnapshot = (): T => {
    const state = store.getState();
    if (
      cachedRef.current.initialized &&
      Object.is(cachedRef.current.state, state) &&
      Object.is(cachedRef.current.selector, selector)
    ) {
      return cachedRef.current.value;
    }
    const next = selector(state);
    if (cachedRef.current.initialized && isEqual(cachedRef.current.value, next)) {
      cachedRef.current.state = state;
      cachedRef.current.selector = selector;
      return cachedRef.current.value;
    }
    cachedRef.current.initialized = true;
    cachedRef.current.state = state;
    cachedRef.current.selector = selector;
    cachedRef.current.value = next;
    return next;
  };

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
