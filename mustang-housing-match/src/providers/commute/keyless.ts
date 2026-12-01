import type { Commute, GeoPoint, ModeResult, TransportMode } from "../../core/domain";
import { CAMPUS_REFERENCE_POINT, REFERENCE_POINT_VERSION } from "../../core/commute/referencePoint";
import { nextWeekdayDeparture, type CommuteProvider } from "../../core/commute/provider";
import { busFromCar, estimateCommute } from "./estimate";
import { KNOWN_SLO_GEOCODES, normalizeFixtureAddress } from "./fixture";

const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const OSRM = "https://router.project-osrm.org/route/v1";
const METERS_PER_MILE = 1609.344;

const ESTIMATE_NOTE = "Estimated from map distance to Kennedy Library. No API key required. Bus time is driving time doubled, plus 10 minutes.";
const ROUTE_NOTE = "Walk, bike, and driving routes from OSRM and OpenStreetMap. Bus time is an estimate. No API key required.";

const OSRM_PROFILE: Record<Exclude<TransportMode, "bus">, string> = { walk: "foot", bike: "bike", car: "driving" };

export interface KeylessOptions {
  fetch: typeof fetch;
  /** When false, only the built-in San Luis Obispo coordinates are used. Unknown addresses are not found. */
  network?: boolean;
  referencePoint?: GeoPoint;
}

/**
 * Commute without a student-supplied key.
 * Known SLO streets resolve offline. Other addresses are geocoded with Nominatim and routed with the
 * public OSRM server. If routing fails after a geocode, times fall back to the same distance estimate.
 * Bus is always an estimate: there is no keyless transit itinerary for SLO.
 */
export function keylessCommuteProvider(opts: KeylessOptions): CommuteProvider {
  const network = opts.network !== false;
  const reference = opts.referencePoint ?? CAMPUS_REFERENCE_POINT;
  return {
    id: "keyless",
    async lookup(address, { now }): Promise<Commute> {
      const local = KNOWN_SLO_GEOCODES[normalizeFixtureAddress(address)] ?? null;
      if (!network) {
        if (!local) return { kind: "address-not-found", referencePointVersion: REFERENCE_POINT_VERSION };
        return estimateCommute(local, now, [ESTIMATE_NOTE], "keyless", reference);
      }
      const origin = local ?? await geocode(opts.fetch, address);
      if (!origin) return { kind: "address-not-found", referencePointVersion: REFERENCE_POINT_VERSION };
      const routed = await routeModes(opts.fetch, origin, reference);
      if (routed) {
        return {
          kind: "ok",
          origin,
          modes: routed,
          transitDeparture: nextWeekdayDeparture(now),
          attribution: [ROUTE_NOTE],
          providerId: "keyless",
          referencePointVersion: REFERENCE_POINT_VERSION,
        };
      }
      return estimateCommute(origin, now, [`${ESTIMATE_NOTE} Street routing was unavailable.`], "keyless", reference);
    },
  };
}

async function geocode(doFetch: typeof fetch, address: string): Promise<GeoPoint | null> {
  try {
    const url = `${NOMINATIM}?format=jsonv2&limit=1&q=${encodeURIComponent(address)}`;
    const res = await doFetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const body = (await res.json()) as { lat?: string; lon?: string }[];
    const hit = Array.isArray(body) ? body[0] : undefined;
    const lat = hit ? Number(hit.lat) : NaN;
    const lon = hit ? Number(hit.lon) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { lat, lon };
  } catch {
    return null;
  }
}

async function routeModes(doFetch: typeof fetch, origin: GeoPoint, destination: GeoPoint): Promise<Record<TransportMode, ModeResult> | null> {
  try {
    const [walk, bike, car] = await Promise.all([
      osrm(doFetch, OSRM_PROFILE.walk, origin, destination),
      osrm(doFetch, OSRM_PROFILE.bike, origin, destination),
      osrm(doFetch, OSRM_PROFILE.car, origin, destination),
    ]);
    if (walk.kind !== "ok" && bike.kind !== "ok" && car.kind !== "ok") return null;
    return { walk, bike, car, bus: busFromCar(car) };
  } catch {
    return null;
  }
}

async function osrm(doFetch: typeof fetch, profile: string, origin: GeoPoint, destination: GeoPoint): Promise<ModeResult> {
  const url = `${OSRM}/${profile}/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false`;
  const res = await doFetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) return { kind: "not-available" };
  const body = (await res.json()) as { code?: string; routes?: { duration?: number; distance?: number }[] };
  const route = body.routes?.[0];
  if (body.code !== "Ok" || typeof route?.duration !== "number" || typeof route.distance !== "number") return { kind: "not-available" };
  return {
    kind: "ok",
    minutes: Math.max(1, Math.round(route.duration / 60)),
    miles: Math.round((route.distance / METERS_PER_MILE) * 100) / 100,
  };
}
