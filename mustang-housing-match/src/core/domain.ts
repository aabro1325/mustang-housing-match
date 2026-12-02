// Domain types shared by every module. Vocabulary follows CONTEXT.md. Pure data: no Chrome, no classes.

export type Provenance = "Listed" | "NotListed" | "Estimated" | "Corrected";

/** A Listing Fact: a value plus where it came from. NotListed facts carry value null and are never guessed. */
export interface Fact<T> {
  value: T | null;
  provenance: Provenance;
}
export const notListed = <T>(): Fact<T> => ({ value: null, provenance: "NotListed" });
export const listed = <T>(value: T): Fact<T> => ({ value, provenance: "Listed" });
export const corrected = <T>(value: T): Fact<T> => ({ value, provenance: "Corrected" });

export type SourceId = "zillow" | "craigslist" | "apartments" | "redfin" | "text" | "manual";
export type LeaseType = "school-year" | "month-to-month" | "12-month";
export type AmenityId = "parking" | "laundry" | "utilitiesIncluded" | "pets" | "furnished";
export const AMENITIES: AmenityId[] = ["parking", "laundry", "utilitiesIncluded", "pets", "furnished"];
export type RentBasis = "per-unit" | "per-person";

export interface ListingFacts {
  address: Fact<string>;
  /** Monthly rent in dollars, in the Rent Basis. */
  rent: Fact<number>;
  rentBasis: RentBasis;
  bedrooms: Fact<number>;
  bathrooms: Fact<number>;
  leaseType: Fact<LeaseType>;
  amenities: Record<AmenityId, Fact<boolean>>;
  /** One-time amounts in dollars. */
  deposit: Fact<number>;
  applicationFee: Fact<number>;
  /** Monthly amounts in dollars. */
  parkingFee: Fact<number>;
  otherMonthlyFees: Fact<number>;
  /** Interior area, when the listing states it. */
  sqft: Fact<number>;
}

export function emptyFacts(): ListingFacts {
  return {
    address: notListed(),
    rent: notListed(),
    rentBasis: "per-unit",
    bedrooms: notListed(),
    bathrooms: notListed(),
    leaseType: notListed(),
    amenities: { parking: notListed(), laundry: notListed(), utilitiesIncluded: notListed(), pets: notListed(), furnished: notListed() },
    deposit: notListed(),
    applicationFee: notListed(),
    parkingFee: notListed(),
    otherMonthlyFees: notListed(),
    sqft: notListed(),
  };
}

export interface FloorPlan {
  id: string;
  name: string;
  facts: Partial<Pick<ListingFacts, "rent" | "bedrooms" | "bathrooms" | "deposit" | "leaseType" | "sqft">>;
}

export interface Listing {
  /** Identity: canonical source URL plus Floor Plan id, or the normalised address for Text and Manual Listings. */
  id: string;
  source: SourceId;
  sourceUrl: string | null;
  floorPlanId: string | null;
  title: string;
  facts: ListingFacts;
  /** ISO 8601 */
  capturedAt: string;
}

export type TransportMode = "walk" | "bike" | "bus" | "car";
export const TRANSPORT_MODES: TransportMode[] = ["walk", "bike", "bus", "car"];
/** 1 is the most important. Each rank is used once across the four categories. */
export type Priority = 1 | 2 | 3 | 4;
export const PRIORITY_RANKS: Priority[] = [1, 2, 3, 4];
export type RoomType = "private" | "shared";
export type Category = "cost" | "commute" | "lease" | "amenities";
export const CATEGORIES: Category[] = ["cost", "commute", "lease", "amenities"];

export interface Preferences {
  /** Per person, per month, dollars. */
  budget: number | null;
  transportMode: TransportMode;
  maxCommuteMinutes: number;
  leaseType: LeaseType;
  roomType: RoomType;
  wantedAmenities: AmenityId[];
  priorities: Record<Category, Priority>;
  /**
   * True only after the student saves a complete ranking.
   * Legacy low/med/high values and ties are not turned into an order automatically.
   */
  prioritiesConfirmed: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  budget: null,
  transportMode: "bike",
  maxCommuteMinutes: 15,
  leaseType: "school-year",
  roomType: "private",
  wantedAmenities: ["parking", "laundry", "utilitiesIncluded"],
  priorities: { cost: 1, commute: 2, lease: 3, amenities: 4 },
  prioritiesConfirmed: false,
};

/** Legacy low/med/high importance. Higher means it mattered more. Rank numbers are the opposite direction. */
const LEGACY_IMPORTANCE: Record<string, number> = { high: 3, med: 2, medium: 2, low: 1 };
const TRANSPORT_VALUES: TransportMode[] = ["walk", "bike", "bus", "car"];
const LEASE_VALUES: LeaseType[] = ["school-year", "month-to-month", "12-month"];
const ROOM_VALUES: RoomType[] = ["private", "shared"];

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * Stored preferences from older builds can omit nested fields. A shallow spread would leave
 * `priorities.commute` undefined and the scorecard would throw while rendering.
 */
export function mergePreferences(saved: Partial<Preferences> | null | undefined): Preferences {
  const base = DEFAULT_PREFERENCES;
  if (!saved || typeof saved !== "object") return { ...base, priorities: { ...base.priorities }, wantedAmenities: [...base.wantedAmenities] };
  const incoming = (saved.priorities ?? {}) as Partial<Record<Category, unknown>>;
  const budget =
    saved.budget === null ? null
    : typeof saved.budget === "number" && Number.isFinite(saved.budget) && saved.budget > 0 ? saved.budget
    : base.budget;
  const maxCommuteMinutes =
    typeof saved.maxCommuteMinutes === "number" && Number.isFinite(saved.maxCommuteMinutes) && saved.maxCommuteMinutes > 0
      ? saved.maxCommuteMinutes
      : base.maxCommuteMinutes;
  const wantedAmenities = Array.isArray(saved.wantedAmenities)
    ? saved.wantedAmenities.filter((a): a is AmenityId => (AMENITIES as readonly string[]).includes(a))
    : [...base.wantedAmenities];
  return {
    budget,
    transportMode: oneOf(saved.transportMode, TRANSPORT_VALUES, base.transportMode),
    maxCommuteMinutes,
    leaseType: oneOf(saved.leaseType, LEASE_VALUES, base.leaseType),
    roomType: oneOf(saved.roomType, ROOM_VALUES, base.roomType),
    wantedAmenities,
    ...interpretStoredPriorities(incoming, (saved as { prioritiesConfirmed?: unknown }).prioritiesConfirmed),
  };
}

function isRank(value: unknown): value is Priority {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

function isUniqueRanking(incoming: Partial<Record<Category, unknown>>): incoming is Record<Category, Priority> {
  const values = CATEGORIES.map((c) => incoming[c]);
  return values.every(isRank) && new Set(values).size === CATEGORIES.length;
}

function importanceOf(value: unknown, fallback: number): number {
  if (isRank(value)) return 5 - value;
  if (typeof value === "string" && value.toLowerCase() in LEGACY_IMPORTANCE) return LEGACY_IMPORTANCE[value.toLowerCase()]!;
  return fallback;
}

/**
 * A confirmed unique 1–4 ranking is kept. Low/med/high, ties, and anything incomplete
 * are not turned into an order: the student is asked to choose. The placeholder order
 * is unused until `prioritiesConfirmed` is true.
 */
export function interpretStoredPriorities(
  incoming: Partial<Record<Category, unknown>> | null | undefined,
  confirmedFlag: unknown,
): { priorities: Record<Category, Priority>; prioritiesConfirmed: boolean } {
  const source = incoming ?? {};
  if (confirmedFlag === true && isUniqueRanking(source)) {
    return {
      priorities: { cost: source.cost, commute: source.commute, lease: source.lease, amenities: source.amenities },
      prioritiesConfirmed: true,
    };
  }
  return {
    priorities: { cost: 1, commute: 2, lease: 3, amenities: 4 },
    prioritiesConfirmed: false,
  };
}

/** @deprecated Use interpretStoredPriorities. Kept so older call sites still compile during tests. */
export function normalizePriorities(incoming: Partial<Record<Category, unknown>> | null | undefined): Record<Category, Priority> {
  return interpretStoredPriorities(incoming, isUniqueRanking(incoming ?? {})).priorities;
}

/** Give `category` the rank, and give the category that had it this category's previous rank. */
export function assignPriorityRank(priorities: Record<Category, Priority>, category: Category, rank: Priority): Record<Category, Priority> {
  const previous = priorities[category];
  if (previous === rank) return priorities;
  const occupant = CATEGORIES.find((c) => c !== category && priorities[c] === rank);
  const next = { ...priorities, [category]: rank };
  if (occupant) next[occupant] = previous;
  return next;
}

export interface GeoPoint {
  lat: number;
  lon: number;
}

export type ModeResult =
  | { kind: "ok"; minutes: number; miles: number; distanceKind: "route" | "estimate" }
  | { kind: "not-available" };

/** The Commute, or why there is none. referencePointVersion flushes caches when the Campus Reference Point moves. */
export type Commute =
  | {
      kind: "ok";
      origin: GeoPoint;
      /** Great-circle miles. Never a travel time and never used in the Fit Score. */
      straightLineMiles: number | null;
      modes: Record<TransportMode, ModeResult>;
      /** ISO 8601 departure used when a transit itinerary exists. */
      transitDeparture: string;
      attribution: string[];
      providerId: string;
      referencePointVersion: number;
    }
  | { kind: "address-not-found"; referencePointVersion: number }
  | { kind: "transient-failure"; message: string; referencePointVersion: number };

export type Status = "saved" | "considering" | "tour-scheduled" | "applied" | "rejected" | "selected";
export const STATUSES: Status[] = ["saved", "considering", "tour-scheduled", "applied", "rejected", "selected"];

export interface Note {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface FitScoreEntry {
  score: number;
  computedAt: string;
}

export interface SavedListing {
  id: string;
  listing: Listing;
  commute: Commute | null;
  status: Status;
  finalist: boolean;
  /** ISO 8601 or null */
  tourAt: string | null;
  landlordQuestions: string[];
  notes: Note[];
  /** Keyed by Member identity id. */
  fitScores: Record<string, FitScoreEntry>;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}
