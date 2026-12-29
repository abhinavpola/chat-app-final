export type HermesSseFrame = {
  readonly id: string | null;
  readonly event: string | null;
  readonly data: string;
};

export async function* parseHermesSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncIterable<HermesSseFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let frameId: string | null = null;
  let frameEvent: string | null = null;
  let dataLines: string[] = [];

  const flush = (): HermesSseFrame | null => {
    if (dataLines.length === 0) {
      frameEvent = null;
      return null;
    }
    const frame: HermesSseFrame = {
      id: frameId,
      event: frameEvent,
      data: dataLines.join("\n"),
    };
    frameEvent = null;
    dataLines = [];
    return frame;
  };

  try {
    while (true) {
      if (signal?.aborted === true) break;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let cursor = 0;
      while (cursor < buffer.length) {
        const nl = buffer.indexOf("\n", cursor);
        if (nl === -1) break;
        const raw = buffer.slice(cursor, nl);
        cursor = nl + 1;
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;

        if (line.length === 0) {
          const out = flush();
          if (out !== null) yield out;
          continue;
        }
        if (line.startsWith(":")) continue;

        const colon = line.indexOf(":");
        const field = colon === -1 ? line : line.slice(0, colon);
        let val = colon === -1 ? "" : line.slice(colon + 1);
        if (val.startsWith(" ")) val = val.slice(1);

        if (field === "id") frameId = val;
        else if (field === "event") frameEvent = val;
        else if (field === "data") dataLines.push(val);
      }
      if (cursor > 0) buffer = buffer.slice(cursor);
    }

    buffer += decoder.decode();
    if (buffer.length > 0) {
      const line = buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer;
      if (line.startsWith("data:")) {
        let val = line.slice(5);
        if (val.startsWith(" ")) val = val.slice(1);
        dataLines.push(val);
      }
    }
    const tail = flush();
    if (tail !== null) yield tail;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore cancel errors
    }
  }
}
