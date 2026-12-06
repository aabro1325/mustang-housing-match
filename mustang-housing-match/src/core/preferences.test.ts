import { describe, it, expect } from "vitest";
import { assignPriorityRank, mergePreferences, type Preferences } from "./domain";

describe("mergePreferences", () => {
  it("fills omitted fields and does not invent a ranking", () => {
    const prefs = mergePreferences({ budget: 1400, priorities: { cost: 1 } } as Partial<Preferences>);
    expect(prefs.budget).toBe(1400);
    expect(prefs.prioritiesConfirmed).toBe(false);
    expect(prefs.maxCommuteMinutes).toBe(15);
    expect(prefs.transportMode).toBe("bike");
  });

  it("does not turn low, medium, and high ties into a ranking", () => {
    const prefs = mergePreferences({
      priorities: { cost: "high", commute: "high", lease: "med", amenities: "low" },
    } as unknown as Partial<Preferences>);
    expect(prefs.prioritiesConfirmed).toBe(false);
  });

  it("keeps a ranking only when the student confirmed it", () => {
    const prefs = mergePreferences({
      priorities: { cost: 4, commute: 1, lease: 2, amenities: 3 },
      prioritiesConfirmed: true,
    });
    expect(prefs.priorities).toEqual({ cost: 4, commute: 1, lease: 2, amenities: 3 });
    expect(prefs.prioritiesConfirmed).toBe(true);
    const unconfirmed = mergePreferences({ priorities: { cost: 4, commute: 1, lease: 2, amenities: 3 } });
    expect(unconfirmed.prioritiesConfirmed).toBe(false);
  });

  it("drops junk amenity ids and non-positive commute limits", () => {
    const prefs = mergePreferences({
      maxCommuteMinutes: 0,
      wantedAmenities: ["laundry", "not-real"] as Preferences["wantedAmenities"],
    });
    expect(prefs.maxCommuteMinutes).toBe(15);
    expect(prefs.wantedAmenities).toEqual(["laundry"]);
  });
});

describe("assignPriorityRank", () => {
  it("swaps so a rank is never used twice", () => {
    const next = assignPriorityRank({ cost: 1, commute: 2, lease: 3, amenities: 4 }, "amenities", 1);
    expect(next).toEqual({ cost: 4, commute: 2, lease: 3, amenities: 1 });
    expect(new Set(Object.values(next)).size).toBe(4);
  });
});
