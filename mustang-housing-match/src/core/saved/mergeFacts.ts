import { AMENITIES, type ListingFacts } from "@/core/domain";

const FACT_KEYS = ["address", "rent", "bedrooms", "bathrooms", "leaseType", "deposit", "applicationFee", "parkingFee", "otherMonthlyFees", "sqft"] as const;

/** Incoming capture updates listed facts. Fields the student corrected stay as they left them. */
export function mergeFacts(existing: ListingFacts, incoming: ListingFacts): ListingFacts {
  const next: ListingFacts = {
    ...incoming,
    amenities: { ...incoming.amenities },
    rentBasis: existing.rent.provenance === "Corrected" ? existing.rentBasis : incoming.rentBasis,
  };
  for (const key of FACT_KEYS) {
    const prev = existing[key];
    if (prev.provenance === "Corrected") Object.assign(next, { [key]: prev });
  }
  for (const id of AMENITIES) {
    if (existing.amenities[id].provenance === "Corrected") next.amenities[id] = existing.amenities[id];
  }
  return next;
}
