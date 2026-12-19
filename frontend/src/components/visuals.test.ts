import { describe, expect, it } from "vitest";
import { hueOf, leaderIndex, logPosition, monogram, span, topShare } from "./visuals";

describe("page visual helpers", () => {
  it("places ranks on a log scale, first = 1, last = 0", () => {
    expect(logPosition(1, 1e8)).toBe(1);
    expect(logPosition(1e8, 1e8)).toBeCloseTo(0);
    expect(logPosition(1e4, 1e8)).toBeCloseTo(0.5);
    expect(logPosition(5e8, 1e8)).toBeCloseTo(0); // clamped
  });

  it("formats the top share at sensible precision", () => {
    expect(topShare(374, 117_963_409)).toBe("0.00032%");
    expect(topShare(2, 100)).toBe("2.0%");
    expect(topShare(55, 100)).toBe("55%");
  });

  it("makes stable avatar colours and letters", () => {
    expect(hueOf("bbc.co.uk")).toBe(hueOf("bbc.co.uk"));
    expect(hueOf("bbc.co.uk")).toBeGreaterThanOrEqual(0);
    expect(hueOf("bbc.co.uk")).toBeLessThan(360);
    expect(monogram("www.python.org")).toBe("P");
    expect(monogram("123.example.com")).toBe("E");
  });

  it("finds the leader in either direction and ignores non-finite values", () => {
    expect(leaderIndex([3, 9, 1])).toBe(1);
    expect(leaderIndex([3, 9, 1], true)).toBe(2);
    expect(leaderIndex([NaN, 2])).toBe(1);
    expect(leaderIndex([])).toBe(-1);
    expect(span([40, 90, 12])).toEqual([12, 90]);
  });
});
