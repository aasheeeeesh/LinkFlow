/** A small random link graph for the decorative hero animation: links prefer big nodes, like the real web. */

export interface FlowNode {
  x: number; // 0..1, relative to the canvas width
  y: number; // 0..1, relative to the canvas height
  weight: number; // 0..1, drives size; higher for nodes that receive more links
}

export interface FlowGraph {
  nodes: FlowNode[];
  edges: [number, number][]; // [source, target]
}

/** Deterministic PRNG (mulberry32), so the picture is the same on every visit and in tests. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * ``n`` nodes on a jittered grid; each node links to ``outLinks`` others chosen with probability proportional to
 * (in-degree + 1) among nearby nodes (preferential attachment), so a few hubs emerge.
 */
export function buildFlowGraph(n = 42, outLinks = 2, seed = 7): FlowGraph {
  const rand = rng(seed);
  const cols = Math.ceil(Math.sqrt(n * 2));
  const rows = Math.ceil(n / cols);
  const nodes: FlowNode[] = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    nodes.push({
      x: (c + 0.5 + (rand() - 0.5) * 0.8) / cols,
      y: (r + 0.5 + (rand() - 0.5) * 0.8) / rows,
      weight: 0,
    });
  }
  const indeg = new Array<number>(n).fill(0);
  const edges: [number, number][] = [];
  const seen = new Set<string>();
  for (let s = 0; s < n; s++) {
    const near = nodes
      .map((p, j) => ({ j, d: Math.hypot(p.x - nodes[s].x, (p.y - nodes[s].y) * 0.6) }))
      .filter((o) => o.j !== s)
      .sort((a, b) => a.d - b.d)
      .slice(0, 8);
    for (let k = 0; k < outLinks; k++) {
      const total = near.reduce((acc, o) => acc + indeg[o.j] + 1, 0);
      let pick = rand() * total;
      let target = near[near.length - 1].j;
      for (const o of near) {
        pick -= indeg[o.j] + 1;
        if (pick <= 0) {
          target = o.j;
          break;
        }
      }
      const key = `${s}>${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([s, target]);
      indeg[target] += 1;
    }
  }
  const max = Math.max(...indeg, 1);
  indeg.forEach((d, i) => (nodes[i].weight = d / max));
  return { nodes, edges };
}
