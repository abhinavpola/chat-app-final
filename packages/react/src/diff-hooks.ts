import { useState } from "react";
import type { DiffChangeItem, ThreadId } from "@chat/core/types";
import { useStoreSelector } from "./store-hooks.tsx";
import { selectArtifacts, type CollectedDiff } from "./thread-artifacts.ts";
export type { CollectedDiff } from "./thread-artifacts.ts";

function collectedDiffsEqual(a: readonly CollectedDiff[], b: readonly CollectedDiff[]): boolean {
  if (a === b) return true;
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i]!;
      return x.key === y.key && x.toolTitle === y.toolTitle && Object.is(x.diff, y.diff);
    })
  );
}

export function renderDiffPatchLines(diff: DiffChangeItem): readonly string[] {
  if (diff.patch !== undefined && diff.patch !== null && diff.patch.length > 0) {
    return diff.patch
      .split("\n")
      .filter((line) => !line.startsWith("--- ") && !line.startsWith("+++ "));
  }
  const lines: string[] = [];
  if (diff.oldText !== undefined && diff.oldText !== null) {
    for (const line of diff.oldText.split("\n")) lines.push(`-${line}`);
  }
  if (diff.newText !== undefined && diff.newText !== null) {
    for (const line of diff.newText.split("\n")) lines.push(`+${line}`);
  }
  return lines;
}

export function useDiffsController(threadId: ThreadId | null) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  const diffs = useStoreSelector((s): readonly CollectedDiff[] => {
    const tid = threadId ?? s.activeThreadId;
    if (tid === null) return [];
    const thread = s.threads[tid];
    if (thread === undefined) return [];
    return selectArtifacts(thread).diffs;
  }, collectedDiffsEqual);

  const safeIndex = diffs.length === 0 ? 0 : Math.min(selectedIndex, diffs.length - 1);
  const activeDiff = diffs[safeIndex];
  const patchLines = activeDiff !== undefined ? renderDiffPatchLines(activeDiff.diff) : [];
  const addedCount = patchLines.filter((l) => l.startsWith("+")).length;
  const removedCount = patchLines.filter((l) => l.startsWith("-")).length;

  return {
    diffs,
    selectedIndex: safeIndex,
    setSelectedIndex,
    activeDiff,
    patchLines,
    addedCount,
    removedCount,
  };
}
