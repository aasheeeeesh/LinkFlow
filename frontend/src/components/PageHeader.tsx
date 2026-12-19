import type { ReactNode } from "react";

export type HeaderArt = "compare" | "disagree" | "converge" | "live" | "play" | "ask" | "about" | "lost";

/** Small static line drawings, one per page, in the page's colour. Decorative only. */
function Art({ kind }: { kind: HeaderArt }) {
  const common = { viewBox: "0 0 160 110", className: `header-art art-${kind}`, "aria-hidden": true } as const;
  switch (kind) {
    case "compare":
      return (
        <svg {...common}>
          <line x1="14" y1="96" x2="150" y2="96" className="a-axis" />
          {[70, 38, 54, 20].map((y, i) => (
            <rect key={i} x={22 + i * 32} y={y} width="20" height={96 - y} rx="4" className={i === 3 ? "a-fill2" : "a-fill"} />
          ))}
        </svg>
      );
    case "disagree":
      return (
        <svg {...common}>
          {[28, 55, 82].map((y, i) => {
            const xs = [[30, 70, 128], [52, 96, 110], [24, 60, 140]][i];
            return (
              <g key={y}>
                <line x1="14" y1={y} x2="150" y2={y} className="a-axis" />
                <line x1={Math.min(...xs)} y1={y} x2={Math.max(...xs)} y2={y} className="a-line" />
                <circle cx={xs[0]} cy={y} r="5" className="a-dot1" />
                <circle cx={xs[1]} cy={y} r="5" className="a-dot2" />
                <circle cx={xs[2]} cy={y} r="5" className="a-dot3" />
              </g>
            );
          })}
        </svg>
      );
    case "converge":
      return (
        <svg {...common}>
          <line x1="14" y1="96" x2="150" y2="96" className="a-axis" />
          <path d="M14 18 L30 80 L44 34 L58 70 L72 46 L86 62 L100 52 L114 58 L128 55 L150 56" className="a-path" />
          <line x1="14" y1="56" x2="150" y2="56" className="a-dash" />
        </svg>
      );
    case "live":
    case "lost":
    case "play":
    case "ask": {
      const nodes: [number, number, number][] = [[80, 55, 12], [30, 28, 6], [132, 26, 7], [28, 88, 6], [130, 88, 6], [80, 12, 5]];
      const edges = kind === "lost" ? [[1, 0], [2, 0], [3, 0], [4, 0]] : [[1, 0], [2, 0], [3, 0], [0, 4], [5, 0], [1, 5], [2, 4]];
      return (
        <svg {...common}>
          {edges.map(([s, t], i) => (
            <line key={i} x1={nodes[s][0]} y1={nodes[s][1]} x2={nodes[t][0]} y2={nodes[t][1]} className="a-edge" />
          ))}
          {nodes.map(([x, y, r], i) => (
            <circle key={`n${i}`} cx={x} cy={y} r={r} className={i === 0 ? "a-hub" : "a-node"} />
          ))}
          {kind === "lost" && (
            <>
              <line x1="92" y1="55" x2="150" y2="55" className="a-dash" />
              <text x="146" y="50" className="a-q" textAnchor="end">?</text>
            </>
          )}
          {kind === "ask" && <path d="M96 40 h44 a8 8 0 0 1 8 8 v14 a8 8 0 0 1 -8 8 h-30 l-10 8 v-8 h-4 a8 8 0 0 1 -8 -8 v-14 a8 8 0 0 1 8 -8z" className="a-bubble" />}
        </svg>
      );
    }
    case "about":
      return (
        <svg {...common}>
          <rect x="36" y="10" width="88" height="92" rx="8" className="a-page" />
          {[28, 42, 56, 70, 84].map((y, i) => (
            <line key={y} x1="50" y1={y} x2={i % 2 ? 98 : 110} y2={y} className="a-text" />
          ))}
        </svg>
      );
  }
}

/** Consistent page opening: eyebrow, title, lede and a small illustration. */
export function PageHeader({
  eyebrow,
  title,
  art,
  children,
  actions,
}: {
  eyebrow: string;
  title: ReactNode;
  art: HeaderArt;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {children && <div className="lede">{children}</div>}
        {actions && <div className="page-header-actions">{actions}</div>}
      </div>
      <Art kind={art} />
    </header>
  );
}
