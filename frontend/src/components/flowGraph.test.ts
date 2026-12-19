import { describe, expect, it } from "vitest";
import { buildFlowGraph, rng } from "./flowGraph";

describe("hero flow graph", () => {
  it("is deterministic for a seed", () => {
    expect(buildFlowGraph(30, 2, 3)).toEqual(buildFlowGraph(30, 2, 3));
    const a = rng(1);
    const b = rng(1);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("has valid, unique, non-self links and positions inside the canvas", () => {
    const g = buildFlowGraph(42, 2, 7);
    expect(g.nodes).toHaveLength(42);
    const keys = new Set(g.edges.map(([s, t]) => `${s}>${t}`));
    expect(keys.size).toBe(g.edges.length);
    for (const [s, t] of g.edges) {
      expect(s).not.toBe(t);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(42);
    }
    for (const n of g.nodes) {
      expect(n.x).toBeGreaterThan(0);
      expect(n.x).toBeLessThan(1);
      expect(n.y).toBeGreaterThan(0);
      expect(n.y).toBeLessThan(1);
      expect(n.weight).toBeGreaterThanOrEqual(0);
      expect(n.weight).toBeLessThanOrEqual(1);
    }
  });

  it("grows hubs: the most-linked node gets several times the average in-links", () => {
    const g = buildFlowGraph(42, 2, 7);
    const indeg = new Array(42).fill(0);
    g.edges.forEach(([, t]) => indeg[t]++);
    expect(Math.max(...indeg)).toBeGreaterThanOrEqual(3 * (g.edges.length / 42));
    expect(g.nodes.some((n) => n.weight === 1)).toBe(true);
  });
});
