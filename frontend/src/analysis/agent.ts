/** Display helpers for the domain agent's answer and its tool trace. */

export const TOOL_LABELS: Record<string, string> = {
  lookup_domain: "Looked up Common Crawl scores",
  own_scores: "Read Linkflow Lab's own algorithm scores",
  who_links_here: "Checked which domains pass it PageRank",
  rank_history: "Read its rank history",
  compare_domains: "Compared domains",
  what_if_links: "Simulated new links (live)",
  hits_from_roots: "Ran HITS (live)",
  top_domains: "Listed the top domains",
};

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name;
}

/** "bbc.co.uk", "a.com, b.org", "a.com → b.org" or "metric: pagerank": a one-line summary of a call's arguments. */
export function describeArgs(args: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (key === "links" && Array.isArray(value)) {
      parts.push(
        value
          .map((l) => (l && typeof l === "object" ? `${(l as { source?: unknown }).source} → ${(l as { target?: unknown }).target}` : String(l)))
          .join(", "),
      );
    } else if (Array.isArray(value)) {
      parts.push(value.map(String).join(", "));
    } else if (key === "domain") {
      parts.push(String(value));
    } else {
      parts.push(`${key}: ${String(value)}`);
    }
  }
  return parts.join(" · ");
}

/** Split a plain-text answer into paragraphs; single newlines inside a paragraph become spaces. */
export function paragraphs(answer: string): string[] {
  return answer
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}

export const EXAMPLE_QUESTIONS = [
  "Why is bbc.co.uk ranked so high?",
  "Compare wikipedia.org, bbc.co.uk and nasa.gov.",
  "Is github.com rising or falling over the last releases?",
  "Which domains pass the most PageRank to python.org?",
  "How does harvard.edu do under TrustRank compared to plain PageRank?",
];
