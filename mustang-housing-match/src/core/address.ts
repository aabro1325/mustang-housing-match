// Address normalisation and Listing identity. Pure.
import type { Listing, SourceId } from "./domain";

const TOKEN_MAP: Record<string, string> = {
  street: "st", avenue: "ave", av: "ave", road: "rd", drive: "dr", boulevard: "blvd", court: "ct", lane: "ln",
  place: "pl", circle: "cir", terrace: "ter", parkway: "pkwy", highway: "hwy",
  apartment: "unit", apt: "unit", ste: "unit", suite: "unit", "#": "unit", no: "unit",
  north: "n", south: "s", east: "e", west: "w",
};
const DROP_PHRASES = [/\bsan luis obispo\b/g, /\bcalifornia\b/g, /\busa\b/g, /\bunited states\b/g];

/** Lowercase, punctuation-free, abbreviation-consistent form of a street address, city/state/zip removed, unit kept. */
export function normalizeAddress(raw: string): string {
  let s = raw.toLowerCase();
  s = s.replace(/#\s*/g, " # ");
  s = s.replace(/[.,;:()'"]/g, " ");
  for (const re of DROP_PHRASES) s = s.replace(re, " ");
  s = s.replace(/\b\d{5}(-\d{4})?\b/g, " ");
  const tokens = s
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => TOKEN_MAP[t] ?? t)
    .filter((t) => t !== "ca");
  // "unit unit 3" → "unit 3" (e.g. "Apt #3")
  const out: string[] = [];
  for (const t of tokens) if (!(t === "unit" && out[out.length - 1] === "unit")) out.push(t);
  return out.join(" ");
}

/** Lowercase host, no query, no hash, no trailing slash. Returns the input unchanged when it is not a URL. */
export function canonicalSourceUrl(url: string): string {
  try {
    const u = new URL(url);
    let path = u.pathname.replace(/\/+$/, "");
    if (path === "") path = "";
    return `${u.protocol}//${u.host.toLowerCase()}${path}`;
  } catch {
    return url.trim();
  }
}

export interface IdentityInput {
  source: SourceId;
  sourceUrl: string | null;
  floorPlanId: string | null;
  address: string | null;
}

/** Canonical source URL plus Floor Plan, or the normalised address for Text and Manual Listings. */
export function listingIdentity(input: IdentityInput): string {
  if (input.sourceUrl) {
    const base = canonicalSourceUrl(input.sourceUrl);
    return input.floorPlanId ? `${base}#plan=${input.floorPlanId}` : base;
  }
  return `address:${normalizeAddress(input.address ?? "")}`;
}

export type DuplicateVerdict =
  | { kind: "same"; reason: string }
  | { kind: "possible"; reason: string }
  | { kind: "different" };

function unitOf(address: string | null): string | null {
  if (!address) return null;
  const m = /\bunit\s+([a-z0-9-]+)/.exec(normalizeAddress(address));
  return m?.[1] ?? null;
}

function bedsOf(listing: Listing): number | null {
  return listing.facts.bedrooms.value;
}

/**
 * Same canonical URL and floor plan is the same listing (a price change updates it).
 * Same address, unit, and bed count from another site is only a possible match.
 * A different floor plan, unit, or bed count is a different listing.
 */
export function classifyDuplicate(existing: Listing, incoming: Listing): DuplicateVerdict {
  if (existing.id && incoming.id && existing.id === incoming.id) return { kind: "same", reason: "This is the same saved listing." };
  const samePlan = !existing.floorPlanId || !incoming.floorPlanId || existing.floorPlanId === incoming.floorPlanId;
  const differentPlan = !!(existing.floorPlanId && incoming.floorPlanId && existing.floorPlanId !== incoming.floorPlanId);
  if (existing.sourceUrl && incoming.sourceUrl) {
    const a = canonicalSourceUrl(existing.sourceUrl);
    const b = canonicalSourceUrl(incoming.sourceUrl);
    if (a === b && samePlan && !differentPlan) return { kind: "same", reason: "This listing URL is already saved. Tracking parameters are ignored." };
    if (a === b && differentPlan) return { kind: "different" };
  }
  if (differentPlan) return { kind: "different" };
  const aa = existing.facts.address.value;
  const ba = incoming.facts.address.value;
  if (!aa || !ba) return { kind: "different" };
  const na = normalizeAddress(aa);
  const nb = normalizeAddress(ba);
  if (!na || na !== nb) return { kind: "different" };
  const unitA = unitOf(aa);
  const unitB = unitOf(ba);
  if (unitA && unitB && unitA !== unitB) return { kind: "different" };
  const bedsA = bedsOf(existing);
  const bedsB = bedsOf(incoming);
  if (bedsA !== null && bedsB !== null && bedsA !== bedsB) return { kind: "different" };
  if (existing.floorPlanId && incoming.floorPlanId && existing.floorPlanId === incoming.floorPlanId) {
    return { kind: "same", reason: "This floor plan at this address is already saved." };
  }
  return { kind: "possible", reason: "This looks like a listing you already saved, possibly from another site. Update that one, or save this separately." };
}

/** Definite duplicate only. Possible cross-site matches are not blocked automatically. */
export function isDuplicate(a: Listing, b: Listing): boolean {
  return classifyDuplicate(a, b).kind === "same";
}
