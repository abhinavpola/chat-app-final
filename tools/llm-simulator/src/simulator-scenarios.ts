export type SimulatorPreset =
  | "smooth"
  | "fast"
  | "stutter"
  | "slow"
  | "reasoning"
  | "tools"
  | "long"
  | "http-error"
  | "stream-error"
  | "drop"
  | "incomplete";

export type SimulatorConfig = {
  readonly preset: SimulatorPreset;
  readonly seed: number;
  readonly ttftMs: number;
  readonly tokensPerSec: number;
  readonly chunkMinChars: number;
  readonly chunkMaxChars: number;
  readonly stutterChance: number;
  readonly stutterMinMs: number;
  readonly stutterMaxMs: number;
  readonly burstChance: number;
  readonly burstChunks: number;
  readonly paragraphs: number;
  readonly includeCode: boolean;
  readonly includeReasoning: boolean;
  readonly includeToolCall: boolean;
  readonly includeCitations: boolean;
  readonly splitSseBytes: boolean;
  readonly httpStatus: number;
  readonly failAfterChunks: number | null;
  readonly dropAfterChunks: number | null;
  readonly incompleteReason: "max_tokens" | "content_filter" | null;
};

export type SimulatorOverrides = Partial<SimulatorConfig>;

const BASE_CONFIG: SimulatorConfig = {
  preset: "smooth",
  seed: 42,
  ttftMs: 40,
  tokensPerSec: 65,
  chunkMinChars: 3,
  chunkMaxChars: 11,
  stutterChance: 0,
  stutterMinMs: 120,
  stutterMaxMs: 450,
  burstChance: 0,
  burstChunks: 4,
  paragraphs: 3,
  includeCode: true,
  includeReasoning: false,
  includeToolCall: false,
  includeCitations: false,
  splitSseBytes: false,
  httpStatus: 200,
  failAfterChunks: null,
  dropAfterChunks: null,
  incompleteReason: null,
};

export const SIMULATOR_PRESETS: Readonly<Record<SimulatorPreset, SimulatorOverrides>> = {
  smooth: {},
  fast: {
    ttftMs: 10,
    tokensPerSec: 260,
    chunkMinChars: 8,
    chunkMaxChars: 24,
    paragraphs: 8,
    includeCode: true,
  },
  stutter: {
    ttftMs: 160,
    tokensPerSec: 45,
    stutterChance: 0.22,
    stutterMinMs: 140,
    stutterMaxMs: 520,
    burstChance: 0.2,
    burstChunks: 6,
    paragraphs: 4,
    includeCode: true,
    splitSseBytes: true,
  },
  slow: {
    ttftMs: 80,
    tokensPerSec: 9,
    chunkMinChars: 2,
    chunkMaxChars: 6,
    paragraphs: 3,
    includeCode: false,
  },
  reasoning: {
    ttftMs: 30,
    tokensPerSec: 80,
    paragraphs: 2,
    includeReasoning: true,
    includeCode: true,
  },
  tools: {
    ttftMs: 25,
    tokensPerSec: 90,
    paragraphs: 2,
    includeReasoning: true,
    includeToolCall: true,
    includeCitations: true,
    includeCode: true,
  },
  long: {
    ttftMs: 10,
    tokensPerSec: 320,
    chunkMinChars: 14,
    chunkMaxChars: 34,
    paragraphs: 24,
    includeCode: true,
  },
  "http-error": {
    httpStatus: 429,
  },
  "stream-error": {
    ttftMs: 20,
    tokensPerSec: 80,
    failAfterChunks: 10,
  },
  drop: {
    ttftMs: 20,
    tokensPerSec: 80,
    dropAfterChunks: 12,
  },
  incomplete: {
    ttftMs: 20,
    tokensPerSec: 90,
    paragraphs: 2,
    incompleteReason: "max_tokens",
  },
};

const LOREM_SENTENCES = [
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
  "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.",
  "Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.",
  "Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium doloremque laudantium, totam rem aperiam.",
  "Nemo enim ipsam voluptatem quia voluptas sit aspernatur aut odit aut fugit, sed quia consequuntur magni dolores eos.",
  "Neque porro quisquam est, qui dolorem ipsum quia dolor sit amet, consectetur, adipisci velit.",
  "At vero eos et accusamus et iusto odio dignissimos ducimus qui blanditiis praesentium voluptatum deleniti atque corrupti.",
] as const;

const CODE_SNIPPET = [
  "```ts",
  "export function measureFrameBudget(samplesMs: readonly number[]): number {",
  "  const slow = samplesMs.filter((ms) => ms > 16.6);",
  "  return slow.length === 0 ? 100 : Math.round(((samplesMs.length - slow.length) / samplesMs.length) * 100);",
  "}",
  "```",
].join("\n");

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isPresetName(value: string): value is SimulatorPreset {
  return Object.prototype.hasOwnProperty.call(SIMULATOR_PRESETS, value);
}

export function resolveSimulatorConfig(
  base: SimulatorOverrides,
  ...layers: readonly (SimulatorOverrides | undefined)[]
): SimulatorConfig {
  let merged: SimulatorOverrides = { ...base };
  for (const layer of layers) {
    if (layer === undefined) continue;
    if (layer.preset !== undefined && isPresetName(layer.preset)) {
      merged = { ...merged, ...SIMULATOR_PRESETS[layer.preset], ...layer };
    } else {
      merged = { ...merged, ...layer };
    }
  }
  const preset =
    merged.preset !== undefined && isPresetName(merged.preset) ? merged.preset : "smooth";
  return {
    ...BASE_CONFIG,
    ...SIMULATOR_PRESETS[preset],
    ...merged,
    preset,
  };
}

function parseBool(value: string): boolean | undefined {
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  return undefined;
}

function parseNum(value: string): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function parseKeyValueOverrides(
  pairs: Readonly<Record<string, string>>,
): SimulatorOverrides {
  const out: Record<string, unknown> = {};
  for (const [rawKey, val] of Object.entries(pairs)) {
    const key = rawKey.toLowerCase();
    switch (key) {
      case "preset":
        if (isPresetName(val)) out["preset"] = val;
        break;
      case "seed":
        out["seed"] = parseNum(val);
        break;
      case "ttft":
      case "ttftms":
        out["ttftMs"] = parseNum(val);
        break;
      case "tps":
      case "tokenspersec":
        out["tokensPerSec"] = parseNum(val);
        break;
      case "chunkmin":
      case "chunkminchars":
        out["chunkMinChars"] = parseNum(val);
        break;
      case "chunkmax":
      case "chunkmaxchars":
        out["chunkMaxChars"] = parseNum(val);
        break;
      case "stutter":
      case "stutterchance":
        out["stutterChance"] = parseNum(val);
        break;
      case "stuttermin":
      case "stutterminms":
        out["stutterMinMs"] = parseNum(val);
        break;
      case "stuttermax":
      case "stuttermaxms":
        out["stutterMaxMs"] = parseNum(val);
        break;
      case "burst":
      case "burstchance":
        out["burstChance"] = parseNum(val);
        break;
      case "burstchunks":
        out["burstChunks"] = parseNum(val);
        break;
      case "paragraphs":
        out["paragraphs"] = parseNum(val);
        break;
      case "code":
      case "includecode":
        out["includeCode"] = parseBool(val);
        break;
      case "reasoning":
      case "includereasoning":
        out["includeReasoning"] = parseBool(val);
        break;
      case "tools":
      case "includetoolcall":
        out["includeToolCall"] = parseBool(val);
        break;
      case "citations":
      case "includecitations":
        out["includeCitations"] = parseBool(val);
        break;
      case "splitsse":
      case "splitssebytes":
        out["splitSseBytes"] = parseBool(val);
        break;
      case "status":
      case "httpstatus":
        out["httpStatus"] = parseNum(val);
        break;
      case "failafter":
      case "failafterchunks":
        out["failAfterChunks"] = val === "null" ? null : parseNum(val);
        break;
      case "dropafter":
      case "dropafterchunks":
        out["dropAfterChunks"] = val === "null" ? null : parseNum(val);
        break;
      default:
        break;
    }
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(out)) {
    if (v !== undefined) clean[k] = v;
  }
  return clean as SimulatorOverrides;
}

// Supports inline prompt overrides like: `/sim preset=stutter tps=30 paragraphs=5`
export function parsePromptDirectives(prompt: string): SimulatorOverrides {
  const match = prompt.match(/(?:^|\s)\/sim\s+([^\n]+)/i);
  if (match === null || match[1] === undefined) return {};
  const pairs: Record<string, string> = {};
  for (const token of match[1].trim().split(/\s+/)) {
    const eq = token.indexOf("=");
    if (eq > 0) {
      pairs[token.slice(0, eq)] = token.slice(eq + 1);
    } else if (isPresetName(token)) {
      pairs["preset"] = token;
    }
  }
  return parseKeyValueOverrides(pairs);
}

export function generateLoremMarkdown(
  config: SimulatorConfig,
  promptEcho: string,
  rng: () => number,
): string {
  const sections: string[] = [];
  const heading = promptEcho.trim().slice(0, 72);
  sections.push(`## Simulated Response (${config.preset})`);
  if (heading.length > 0) {
    sections.push(`> Echo: ${heading}`);
  }

  for (let p = 0; p < Math.max(1, config.paragraphs); p++) {
    const sentenceCount = 2 + Math.floor(rng() * 3);
    const sentences: string[] = [];
    for (let s = 0; s < sentenceCount; s++) {
      const idx = Math.floor(rng() * LOREM_SENTENCES.length);
      sentences.push(LOREM_SENTENCES[idx]!);
    }
    sections.push(sentences.join(" "));
    if (p === 0) {
      sections.push(
        "- Deterministic **Lorem Ipsum** token stream\n- Configurable `tps`, `stutter`, `burst`, and `splitSse` wire stress",
      );
      sections.push(
        "| Metric | Value | Status |\n| --- | --- | --- |\n| Throughput | 449 MiB/s | Optimal |\n| Scroll drift | 0 px | Pinned |",
      );
    }
    if (config.includeCode && p === Math.min(1, config.paragraphs - 1)) {
      sections.push(CODE_SNIPPET);
    }
  }

  return sections.join("\n\n");
}

export function chunkText(
  text: string,
  minChars: number,
  maxChars: number,
  rng: () => number,
): string[] {
  const lo = Math.max(1, Math.floor(minChars));
  const hi = Math.max(lo, Math.floor(maxChars));
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const size = lo + Math.floor(rng() * (hi - lo + 1));
    chunks.push(text.slice(cursor, cursor + size));
    cursor += size;
  }
  return chunks;
}
