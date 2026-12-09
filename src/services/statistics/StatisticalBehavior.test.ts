import { describe, it, expect } from "vitest";
import StatisticalBehavior from "./StatisticalBehavior";

const baseBehavior = {
  _id: "hiker__temperate__mtn",
  n: 100,
  hierarchy: ["hiker", "temperate", "mtn"],
  distances: [0.3, 1.5, 5.5, 9.9],
};

describe("StatisticalBehavior", () => {
  it("copies fields from the input data", () => {
    const b = new StatisticalBehavior(baseBehavior);
    expect(b._id).toBe(baseBehavior._id);
    expect(b.n).toBe(baseBehavior.n);
    expect(b.hierarchy).toEqual(baseBehavior.hierarchy);
    expect(b.distances).toEqual(baseBehavior.distances);
  });

  it("getDistanceProbabilities pairs each distance with its quantile label", () => {
    const b = new StatisticalBehavior(baseBehavior);
    expect(b.getDistanceProbabilities()).toEqual([
      { label: "25%", value: 0.3 },
      { label: "50%", value: 1.5 },
      { label: "75%", value: 5.5 },
      { label: "95%", value: 9.9 },
    ]);
  });

  it("getName returns the _id", () => {
    const b = new StatisticalBehavior(baseBehavior);
    expect(b.getName()).toBe(baseBehavior._id);
  });

  it("toJSON includes the public fields", () => {
    const b = new StatisticalBehavior(baseBehavior);
    const json = b.toJSON();
    expect(json._id).toBe(baseBehavior._id);
    expect(json.distances).toEqual(baseBehavior.distances);
  });
});
