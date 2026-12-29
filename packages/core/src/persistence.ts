import typia from "typia";
import { checkAppInvariants } from "./invariants.ts";
import type { AppState, RunnableGraph, SideChat, Thread } from "./types.ts";

const isParseAppState = typia.json.createIsParse<AppState>();
const stringifyAppState = typia.json.createStringify<AppState>();
const isAppState = typia.createIs<AppState>();

function materializeGraph<G extends RunnableGraph>(graph: G): G {
  if (graph.run.status === "idle" || graph.run.assistantNode === undefined) return graph;
  const { assistantNode, ...run } = graph.run;
  return {
    ...graph,
    nodes: { ...graph.nodes, [assistantNode.id]: assistantNode },
    run,
  };
}

function materializeState(state: AppState): AppState {
  let threads: Record<string, Thread> | null = null;
  for (const id of Object.keys(state.threads)) {
    const t = state.threads[id]!;
    const next = materializeGraph(t);
    if (next !== t) {
      if (threads === null) threads = { ...state.threads };
      threads[id] = next;
    }
  }
  let sideChats: Record<string, SideChat> | null = null;
  for (const id of Object.keys(state.sideChats)) {
    const sc = state.sideChats[id]!;
    const next = materializeGraph(sc);
    if (next !== sc) {
      if (sideChats === null) sideChats = { ...state.sideChats };
      sideChats[id] = next;
    }
  }
  if (threads === null && sideChats === null) return state;
  return {
    ...state,
    threads: threads ?? state.threads,
    sideChats: sideChats ?? state.sideChats,
  };
}

export function serializeAppState(state: AppState): string {
  return stringifyAppState(materializeState(state));
}

export function deserializeAppState(json: string): AppState | null {
  let parsed: AppState | null;
  try {
    parsed = isParseAppState(json);
  } catch {
    return null;
  }
  if (parsed === null || parsed === undefined) {
    return null;
  }
  if (checkAppInvariants(parsed).length > 0) {
    return null;
  }
  return parsed;
}

export function validateAppState(value: unknown): value is AppState {
  return isAppState(value) && checkAppInvariants(value).length === 0;
}
