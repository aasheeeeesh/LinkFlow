import { useEffect, useRef } from "react";
import { cssVar, useThemeVersion, withAlpha } from "../theme";
import { buildFlowGraph } from "./flowGraph";

const GRAPH = buildFlowGraph();
const PARTICLES_PER_EDGE = 1;

/**
 * Decorative background: particles stream along links and make the receiving nodes glow, the way rank flows to
 * well-linked domains. Static when the visitor prefers reduced motion; paused when off screen or the tab is hidden.
 */
export function FlowField() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const themeVersion = useThemeVersion();

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const colors = {
      a: cssVar("--accent") || "#7c8cff",
      b: cssVar("--accent-2") || cssVar("--series-3") || "#2dd4bf",
      edge: cssVar("--edge") || "#64748b",
    };
    const particles = GRAPH.edges.flatMap((_, e) =>
      Array.from({ length: PARTICLES_PER_EDGE }, (_, k) => ({ e, t: (e * 0.137 + k / PARTICLES_PER_EDGE) % 1, speed: 0.12 + ((e * 7919) % 100) / 900 })),
    );
    const glow = new Array<number>(GRAPH.nodes.length).fill(0);
    let w = 0;
    let h = 0;
    let raf = 0;
    let visible = true;
    let last = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const pos = (i: number) => [GRAPH.nodes[i].x * w, GRAPH.nodes[i].y * h] as const;

    const draw = (dt: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1;
      ctx.strokeStyle = withAlpha(colors.edge, 0.22);
      ctx.beginPath();
      for (const [s, t] of GRAPH.edges) {
        const [x1, y1] = pos(s);
        const [x2, y2] = pos(t);
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();

      for (const p of particles) {
        p.t += p.speed * dt;
        if (p.t >= 1) {
          p.t -= 1;
          glow[GRAPH.edges[p.e][1]] = 1;
        }
        const [s, t] = GRAPH.edges[p.e];
        const [x1, y1] = pos(s);
        const [x2, y2] = pos(t);
        const x = x1 + (x2 - x1) * p.t;
        const y = y1 + (y2 - y1) * p.t;
        ctx.fillStyle = withAlpha(colors.b, 0.85);
        ctx.beginPath();
        ctx.arc(x, y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      GRAPH.nodes.forEach((n, i) => {
        glow[i] = Math.max(0, glow[i] - dt * 1.6);
        const [x, y] = pos(i);
        const r = 2.5 + n.weight * 9;
        const halo = r * (2.2 + glow[i] * 1.5);
        const g = ctx.createRadialGradient(x, y, 0, x, y, halo);
        g.addColorStop(0, withAlpha(colors.a, 0.35 + glow[i] * 0.4));
        g.addColorStop(1, withAlpha(colors.a, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, halo, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = withAlpha(colors.a, 0.55 + n.weight * 0.45);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    const loop = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      draw(dt);
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      if (reduced || raf || !visible || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    resize();
    draw(0);
    const ro = new ResizeObserver(() => {
      resize();
      draw(0);
    });
    ro.observe(el);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(el);
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    start();
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [themeVersion]);

  return <canvas ref={canvas} className="flow-field" aria-hidden="true" />;
}
