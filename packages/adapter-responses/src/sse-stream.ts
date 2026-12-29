export type SseFrame = {
  readonly event: string | null;
  readonly data: string;
};

const COLON = 58; // ':'
const CR = 13; // '\r'
const SPACE = 32; // ' '

export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncIterable<SseFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent: string | null = null;
  const dataLines: string[] = [];

  const flushFrame = (): SseFrame | null => {
    const count = dataLines.length;
    if (count === 0) {
      currentEvent = null;
      return null;
    }
    const frame: SseFrame = {
      event: currentEvent,
      data: count === 1 ? dataLines[0]! : dataLines.join("\n"),
    };
    currentEvent = null;
    dataLines.length = 0;
    return frame;
  };

  const parseField = (text: string, start: number, end: number): void => {
    if (text.charCodeAt(start) === COLON) return;
    const colon = text.indexOf(":", start);
    const hasColon = colon !== -1 && colon < end;
    const fieldEnd = hasColon ? colon : end;
    const fieldLen = fieldEnd - start;
    let valStart = hasColon ? colon + 1 : end;
    if (valStart < end && text.charCodeAt(valStart) === SPACE) {
      valStart++;
    }
    if (fieldLen === 4 && text.startsWith("data", start)) {
      dataLines.push(text.slice(valStart, end));
    } else if (fieldLen === 5 && text.startsWith("event", start)) {
      currentEvent = text.slice(valStart, end);
    }
  };

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        return;
      }
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      const decoded = decoder.decode(value, { stream: true });
      const text = buffer.length === 0 ? decoded : buffer + decoded;

      let pos = 0;
      let nl = text.indexOf("\n", pos);
      while (nl !== -1) {
        const end = nl > pos && text.charCodeAt(nl - 1) === CR ? nl - 1 : nl;
        if (end === pos) {
          const frame = flushFrame();
          if (frame !== null) {
            yield frame;
          }
        } else {
          parseField(text, pos, end);
        }
        pos = nl + 1;
        nl = text.indexOf("\n", pos);
      }

      buffer = pos === 0 ? text : pos < text.length ? text.slice(pos) : "";
    }

    const finalText = buffer + decoder.decode();
    if (finalText.length > 0) {
      const end =
        finalText.charCodeAt(finalText.length - 1) === CR ? finalText.length - 1 : finalText.length;
      if (end > 0) {
        parseField(finalText, 0, end);
      }
    }
    const finalFrame = flushFrame();
    if (finalFrame !== null) {
      yield finalFrame;
    }
  } finally {
    reader.releaseLock();
  }
}
