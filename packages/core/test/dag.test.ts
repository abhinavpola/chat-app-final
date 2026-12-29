import { expect, test } from "bun:test";
import { getChildrenOf, isValidDag, type DagContainer } from "../src/dag.ts";
import { makeMessageNode } from "../src/graph-transitions.ts";

const root = makeMessageNode("u", null, "user", "complete", 0);
const first = makeMessageNode("a", "u", "assistant", "complete", 1);
const second = makeMessageNode("b", "u", "assistant", "complete", 2);
const graph: DagContainer = {
  rootIds: ["u"],
  nodes: { a: first, u: root },
  activeChildByParent: { u: "a" },
};

test("branch order is snapshot-local even when active edges are shared", () => {
  expect(getChildrenOf(graph, "u")).toEqual(["a"]);
  const replay = { ...graph, nodes: { ...graph.nodes, b: second } };
  expect(getChildrenOf(replay, "u")).toEqual(["a", "b"]);
  expect(getChildrenOf(graph, "u")).toEqual(["a"]);
  expect(isValidDag(replay)).toBe(true);
});

test("validation checks inactive branches, including cycles detached from all roots", () => {
  const invalid = (parentId: string | null) => ({
    ...graph,
    nodes: { ...graph.nodes, b: { ...second, parentId } },
  });
  expect(isValidDag(invalid(null))).toBe(false);
  expect(isValidDag(invalid("missing"))).toBe(false);
  expect(isValidDag(invalid("b"))).toBe(false);
  const detached = invalid("c");
  expect(
    isValidDag({
      ...detached,
      nodes: { ...detached.nodes, c: { ...root, id: "c", parentId: "b" } },
    }),
  ).toBe(false);
});
