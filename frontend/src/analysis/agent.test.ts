import { describe, expect, it } from "vitest";
import { describeArgs, paragraphs, toolLabel } from "./agent";

describe("agent display helpers", () => {
  it("labels known tools and passes unknown names through", () => {
    expect(toolLabel("who_links_here")).toBe("Checked which domains pass it PageRank");
    expect(toolLabel("mystery")).toBe("mystery");
  });

  it("summarises arguments on one line", () => {
    expect(describeArgs({ domain: "bbc.co.uk" })).toBe("bbc.co.uk");
    expect(describeArgs({ domains: ["a.com", "b.org"] })).toBe("a.com, b.org");
    expect(describeArgs({ domain: "a.com", links: [{ source: "x.com", target: "a.com" }] })).toBe("a.com · x.com → a.com");
    expect(describeArgs({ metric: "pagerank", limit: 5 })).toBe("metric: pagerank · limit: 5");
    expect(describeArgs({})).toBe("");
  });

  it("splits answers into paragraphs", () => {
    expect(paragraphs("First line\nsame paragraph.\n\n  Second.  \n\n\n")).toEqual(["First line same paragraph.", "Second."]);
    expect(paragraphs("")).toEqual([]);
  });
});
