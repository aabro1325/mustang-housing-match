import { describe, expect, it } from "vitest";
import { listed, type FloorPlan } from "@/core/domain";
import { dedupeFloorPlans } from "./floorPlans";

function plan(partial: Partial<FloorPlan> & Pick<FloorPlan, "id" | "name">): FloorPlan {
  return { facts: {}, ...partial };
}

describe("dedupeFloorPlans", () => {
  it("collapses a plan that a site rendered twice with the same beds, baths, and rent", () => {
    const a = plan({
      id: "Townhome A",
      name: "Townhome A · 3 bd / 3 ba · $3,850",
      facts: { rent: listed(3850), bedrooms: listed(3), bathrooms: listed(3), sqft: listed(1312) },
    });
    const copy = plan({ ...a, id: "Townhome A" });
    expect(dedupeFloorPlans([a, copy, plan({
      id: "Townhome B",
      name: "Townhome B · 3 bd / 2.5 ba · $3,650",
      facts: { rent: listed(3650), bedrooms: listed(3), bathrooms: listed(2.5) },
    })])).toHaveLength(2);
  });

  it("keeps different units and drops the plan summary that repeats one of them", () => {
    const summary = plan({
      id: "A1",
      name: "A1 · 2 bd / 1 ba · $2,100",
      facts: { rent: listed(2100), bedrooms: listed(2), bathrooms: listed(1) },
    });
    const unit = plan({
      id: "A1#104",
      name: "A1 · Unit 104 · 2 bd / 1 ba · $2,100",
      facts: { rent: listed(2100), bedrooms: listed(2), bathrooms: listed(1) },
    });
    const again = plan({ ...unit });
    const other = plan({
      id: "A1#210",
      name: "A1 · Unit 210 · 2 bd / 1 ba · $2,200",
      facts: { rent: listed(2200), bedrooms: listed(2), bathrooms: listed(1) },
    });
    const result = dedupeFloorPlans([summary, unit, again, other]);
    expect(result.map((p) => p.id)).toEqual(["A1#104", "A1#210"]);
  });
});