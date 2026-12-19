/** Small pure helpers behind the page visuals (rank scale, "top x%" badge, avatars, leaders, dot plots). */

/**
 * Where a rank sits on a log scale from the last domain (0) to the first (1).
 * Log, because ranks span 1 to ~10^8 and a linear bar would put every known domain at the very top.
 */
export function logPosition(rank: number, total: number): number {
  if (total <= 1 || rank <= 1) return 1;
  const r = Math.min(Math.max(rank, 1), total);
  return 1 - Math.log10(r) / Math.log10(total);
}

/** Share of domains ranked at or above this one, as a short human string: "0.00032%", "12%". */
export function topShare(rank: number, total: number): string {
  const pct = (100 * rank) / total;
  if (pct >= 10) return `${Math.round(pct)}%`;
  if (pct >= 1) return `${pct.toFixed(1)}%`;
  return `${Number(pct.toPrecision(2))}%`;
}

/** Stable hue (0..359) for a string, so a domain keeps its avatar colour everywhere. */
export function hueOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 360;
}

/** First letter of the domain's first label, for its avatar ("www." and digits-only labels skipped). */
export function monogram(domain: string): string {
  const label = domain.split(".").find((l) => l && l !== "www" && /[a-z]/i.test(l)) ?? domain;
  return (label.match(/[a-z0-9]/i)?.[0] ?? "?").toUpperCase();
}

/** Index of the best value (highest, or lowest when ``lowerIsBetter``); -1 for an empty list. */
export function leaderIndex(values: number[], lowerIsBetter = false): number {
  let best = -1;
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    if (best < 0 || (lowerIsBetter ? v < values[best] : v > values[best])) best = i;
  });
  return best;
}

/** Min and max of a set of percentiles, for the line joining the dots in a dot plot. */
export function span(values: number[]): [number, number] {
  return [Math.min(...values), Math.max(...values)];
}
