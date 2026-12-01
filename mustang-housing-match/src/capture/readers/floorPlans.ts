import type { FloorPlan } from "@/core/domain";

/**
 * Listing sites repeat floor plans.
 * Apartments.com renders the pricing grid twice (a desktop copy and a mobile/print copy),
 * both with the same row markup. Zillow's building JSON repeats a unit inside `floorPlans`
 * and sometimes also emits the plan summary next to that unit. Readers collect every row.
 * This identity check runs for every source so those copies collapse to one plan,
 * while two different units of the same plan stay separate.
 */
export function dedupeFloorPlans(plans: FloorPlan[]): FloorPlan[] {
  const namesWithUnits = new Set<string>();
  for (const plan of plans) {
    if (unitToken(plan)) namesWithUnits.add(planName(plan));
  }
  const withoutSummaries = plans.filter((plan) => unitToken(plan) || !namesWithUnits.has(planName(plan)));

  const kept: FloorPlan[] = [];
  for (const plan of withoutSummaries) {
    const index = kept.findIndex((existing) => samePlan(existing, plan));
    if (index === -1) kept.push(plan);
    else if (richness(plan) > richness(kept[index]!)) kept[index] = plan;
  }
  return uniqueIds(kept);
}

function planName(plan: FloorPlan): string {
  return plan.name
    .toLowerCase()
    .replace(/·/g, " ")
    .replace(/\$[\d,]+/g, " ")
    .replace(/\bunit\s*[#:]?\s*[a-z0-9-]+\b/g, " ")
    .replace(/\b\d+(?:\.\d+)?\s*(?:bd|ba|bed|beds|bath|baths)\b/g, " ")
    .replace(/\b[\d,]+\s*(?:sq\.?\s*ft|sqft|square feet)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function unitToken(plan: FloorPlan): string | null {
  const fromName = /\bunit\s*[#:]?\s*([a-z0-9-]+)/i.exec(plan.name);
  if (fromName?.[1]) return fromName[1].toLowerCase();
  const fromId = /#([a-z0-9-]+)$/i.exec(plan.id);
  if (!fromId?.[1] || /^(bd|ba|bed|bath)/i.test(fromId[1])) return null;
  const token = fromId[1].toLowerCase();
  // A plan passed through as its own unit uses the plan name as the suffix (A1#A1). That is not a unit.
  if (token === planName(plan).replace(/\s+/g, "")) return null;
  return token;
}

function factNum(plan: FloorPlan, key: "bedrooms" | "bathrooms" | "rent" | "sqft" | "deposit"): number | null {
  const value = plan.facts[key]?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function compatible(a: number | null, b: number | null): boolean {
  return a === null || b === null || a === b;
}

function samePlan(a: FloorPlan, b: FloorPlan): boolean {
  if (planName(a) !== planName(b)) return false;
  const ua = unitToken(a);
  const ub = unitToken(b);
  if (ua || ub) return ua === ub && compatible(factNum(a, "bedrooms"), factNum(b, "bedrooms")) && compatible(factNum(a, "bathrooms"), factNum(b, "bathrooms"));
  return compatible(factNum(a, "bedrooms"), factNum(b, "bedrooms"))
    && compatible(factNum(a, "bathrooms"), factNum(b, "bathrooms"))
    && compatible(factNum(a, "rent"), factNum(b, "rent"))
    && compatible(factNum(a, "sqft"), factNum(b, "sqft"));
}

function richness(plan: FloorPlan): number {
  return ["rent", "bedrooms", "bathrooms", "sqft", "deposit", "leaseType"].filter((key) => {
    const fact = plan.facts[key as keyof FloorPlan["facts"]];
    return fact?.value != null;
  }).length + (unitToken(plan) ? 1 : 0);
}

function uniqueIds(plans: FloorPlan[]): FloorPlan[] {
  const seen = new Map<string, number>();
  return plans.map((plan) => {
    const count = seen.get(plan.id) ?? 0;
    seen.set(plan.id, count + 1);
    return count === 0 ? plan : { ...plan, id: `${plan.id}#${count + 1}` };
  });
}
