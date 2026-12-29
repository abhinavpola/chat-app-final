type DefinedValuesResult<T extends Record<string, unknown>> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

export function definedValues<T extends Record<string, unknown>>(obj: T): DefinedValuesResult<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out as DefinedValuesResult<T>;
}

const utf8Decoder = new TextDecoder();

export function decodeBase64Utf8(b64: string): string {
  const fromBase64 = (Uint8Array as unknown as { fromBase64?: (input: string) => Uint8Array })
    .fromBase64;
  if (typeof fromBase64 === "function") {
    return utf8Decoder.decode(fromBase64(b64));
  }
  if (typeof atob === "function") {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return utf8Decoder.decode(bytes);
  }
  return Buffer.from(b64, "base64").toString("utf8");
}

export function createId(prefix?: string): string {
  const core =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
  return prefix !== undefined ? `${prefix}_${core}` : core;
}

export type AsyncQueue<T> = {
  push(item: T): void;
  close(): void;
  [Symbol.asyncIterator](): AsyncIterator<T>;
};

export function createAsyncQueue<T>(): AsyncQueue<T> {
  const buffer: T[] = [];
  const waiters: Array<(result: IteratorResult<T>) => void> = [];
  let closed = false;

  return {
    push(item: T) {
      if (closed) return;
      const waiter = waiters.shift();
      if (waiter !== undefined) {
        waiter({ value: item, done: false });
      } else {
        buffer.push(item);
      }
    },
    close() {
      if (closed) return;
      closed = true;
      while (waiters.length > 0) {
        const waiter = waiters.shift();
        waiter?.({ value: undefined as unknown as T, done: true });
      }
    },
    [Symbol.asyncIterator](): AsyncIterator<T> {
      return {
        next(): Promise<IteratorResult<T>> {
          if (buffer.length > 0) {
            return Promise.resolve({ value: buffer.shift() as T, done: false });
          }
          if (closed) {
            return Promise.resolve({ value: undefined as unknown as T, done: true });
          }
          return new Promise<IteratorResult<T>>((resolve) => {
            waiters.push(resolve);
          });
        },
      };
    },
  };
}
