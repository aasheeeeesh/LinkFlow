import { describe, expect, it } from "vitest";
import { fuzzy, PAGES, paletteResults } from "./palette";
import { normalizeTheme } from "../theme";

describe("command palette", () => {
  it("lists every page for an empty query", () => {
    expect(paletteResults("  ")).toEqual(PAGES);
  });

  it("offers a lookup for one domain, and accepts pasted URLs", () => {
    const r = paletteResults("https://www.BBC.co.uk/news");
    expect(r[0]).toMatchObject({ id: "lookup", to: "/domain/www.BBC.co.uk" });
  });

  it("offers a comparison for several domains", () => {
    expect(paletteResults("wikipedia.org, bbc.co.uk nasa.gov")[0]).toMatchObject({
      id: "compare",
      to: "/compare?d=wikipedia.org,bbc.co.uk,nasa.gov",
    });
  });

  it("fuzzy-matches pages and always offers to ask the agent", () => {
    const r = paletteResults("conv");
    expect(r.map((i) => i.id)).toContain("p-conv");
    expect(r[r.length - 1]).toMatchObject({ id: "ask", to: "/ask?q=conv" });
    expect(paletteResults("pg").some((i) => i.id === "p-play")).toBe(true);
    expect(paletteResults("ab").some((i) => i.id === "ask")).toBe(false); // too short to ask
  });

  it("never mentions the agent when the server runs without it", () => {
    for (const q of ["", "ask the agent", "why is bbc.co.uk high"]) {
      expect(paletteResults(q, false).filter((i) => i.to.startsWith("/ask"))).toEqual([]);
    }
  });

  it("fuzzy needs the letters in order", () => {
    expect(fuzzy("Playground", "plgd")).toBe(true);
    expect(fuzzy("Playground", "dgp")).toBe(false);
  });
});

describe("theme names", () => {
  it("keeps valid themes, maps old light/dark, rejects junk", () => {
    expect(normalizeTheme("terminal")).toBe("terminal");
    expect(normalizeTheme("dark")).toBe("aurora");
    expect(normalizeTheme("light")).toBe("daylight");
    expect(normalizeTheme("neon")).toBe("system");
    expect(normalizeTheme(null)).toBe("system");
  });
});
