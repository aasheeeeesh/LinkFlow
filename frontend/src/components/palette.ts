/** Command palette entries: jump to a page, look up or compare domains, or ask the agent. */

import { tidyQuery } from "./SearchBox";

export interface PaletteItem {
  id: string;
  label: string;
  hint: string;
  to: string;
}

export const PAGES: PaletteItem[] = [
  { id: "p-home", label: "Lookup", hint: "Search a domain, top 25", to: "/" },
  { id: "p-compare", label: "Compare", hint: "Up to 10 domains side by side", to: "/compare" },
  { id: "p-dis", label: "Disagreements", hint: "Where algorithms disagree", to: "/disagreements" },
  { id: "p-conv", label: "Convergence Lab", hint: "How fast each run converged", to: "/convergence" },
  { id: "p-live", label: "Live analysis", hint: "PageRank, what-if, HITS on demand", to: "/live" },
  { id: "p-play", label: "Playground", hint: "Draw a graph and step through algorithms", to: "/playground" },
  { id: "p-ask", label: "Ask the agent", hint: "Questions in plain English", to: "/ask" },
  { id: "p-about", label: "About & methodology", hint: "How every number is computed", to: "/about" },
];

const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

/** Every character of ``needle`` appears in order in ``hay`` (case-insensitive). */
export function fuzzy(hay: string, needle: string): boolean {
  const h = hay.toLowerCase();
  let i = 0;
  for (const ch of needle.toLowerCase()) {
    i = h.indexOf(ch, i);
    if (i < 0) return false;
    i++;
  }
  return true;
}

export function paletteResults(query: string, agent = true): PaletteItem[] {
  const q = query.trim();
  const pages = agent ? PAGES : PAGES.filter((p) => p.id !== "p-ask");
  if (!q) return pages;
  const out: PaletteItem[] = [];
  const parts = q.split(/[\s,]+/).map(tidyQuery).filter(Boolean);
  if (parts.length >= 2 && parts.length <= 10 && parts.every((p) => DOMAIN.test(p))) {
    out.push({ id: "compare", label: `Compare ${parts.join(", ")}`, hint: "Side by side", to: `/compare?d=${parts.join(",")}` });
  } else if (parts.length === 1 && DOMAIN.test(parts[0])) {
    out.push({ id: "lookup", label: `Look up ${parts[0]}`, hint: "Scores, explanation, history", to: `/domain/${encodeURIComponent(parts[0])}` });
  }
  out.push(...pages.filter((p) => fuzzy(p.label, q) || (q.length > 2 && fuzzy(p.hint, q))));
  if (agent && q.length >= 3) {
    out.push({ id: "ask", label: `Ask the agent: “${q}”`, hint: "AI answer from the site's data", to: `/ask?q=${encodeURIComponent(q)}` });
  }
  return out;
}
