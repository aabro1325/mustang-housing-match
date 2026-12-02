import type { Commute, GeoPoint, ModeResult, TransportMode } from "../../core/domain";
import { CAMPUS_REFERENCE_POINT, REFERENCE_POINT_VERSION } from "../../core/commute/referencePoint";
import { classifyHttpFailure, haversineMiles, nextWeekdayDeparture, type CommuteProvider } from "../../core/commute/provider";

const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const OSRM = "https://router.project-osrm.org/route/v1";
const METERS_PER_MILE = 1609.344;
const OSRM_PROFILE: Record<Exclude<TransportMode, "bus">, string> = { walk: "foot", bike: "bike", car: "driving" };

const ROUTE_NOTE = "Walk, bike, and driving routes from the public OSRM demo and OpenStreetMap. Straight-line distance is not a route. Bus itineraries are not available without a transit service.";
const RATE_LIMIT = "The routing service is rate-limiting requests. Wait a moment, then retry. No travel time was invented.";

export interface KeylessOptions {
  fetch: typeof fetch;
  /** Base URL of a dev-hosted proxy. When set, the extension does not call Nominatim or OSRM directly. */
  proxy?: string;
  referencePoint?: GeoPoint;
}

/**
 * Live commute with no student API key.
 * Walk, bike, and driving times come only from a routing response (OSRM, or a dev proxy).
 * Straight-line miles are reported separately and are not travel times.
 * Bus is Not available unless the proxy returns a transit itinerary.
 * Distance-formula times and the old "bus = 2x drive + 10" rule are not used.
 */
export function keylessCommuteProvider(opts: KeylessOptions): CommuteProvider {
  const reference = opts.referencePoint ?? CAMPUS_REFERENCE_POINT;
  const proxy = opts.proxy?.trim() ?? "";
  return {
    id: proxy ? "commute-proxy" : "osm",
    async lookup(address, { now }): Promise<Commute> {
      try {
        if (proxy) return await fromProxy(opts.fetch, proxy, address, now, reference);
        return await fromPublicOsm(opts.fetch, address, now, reference);
      } catch (e) {
        if (e instanceof RateLimitError) {
          return { kind: "transient-failure", message: RATE_LIMIT, referencePointVersion: REFERENCE_POINT_VERSION };
        }
        const message = e instanceof Error ? e.message : "Commute lookup failed.";
        return { kind: "transient-failure", message, referencePointVersion: REFERENCE_POINT_VERSION };
      }
    },
  };
}

class RateLimitError extends Error {}

async function request(doFetch: typeof fetch, url: string, ms = 8000): Promise<Response> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Response>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Commute lookup timed out.")), ms);
  });
  try {
    return await Promise.race([
      doFetch(url, { headers: { Accept: "application/json" } }),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fromPublicOsm(doFetch: typeof fetch, address: string, now: Date, reference: GeoPoint): Promise<Commute> {
  const origin = await geocode(doFetch, address);
  if (!origin) return { kind: "address-not-found", referencePointVersion: REFERENCE_POINT_VERSION };
  const straightLineMiles = roundMiles(haversineMiles(origin, reference));
  const [walk, bike, car] = await Promise.all([
    osrm(doFetch, OSRM_PROFILE.walk, origin, reference),
    osrm(doFetch, OSRM_PROFILE.bike, origin, reference),
    osrm(doFetch, OSRM_PROFILE.car, origin, reference),
  ]);
  return {
    kind: "ok",
    origin,
    straightLineMiles,
    modes: { walk, bike, car, bus: { kind: "not-available" } },
    transitDeparture: nextWeekdayDeparture(now),
    attribution: [ROUTE_NOTE],
    providerId: "osm",
    referencePointVersion: REFERENCE_POINT_VERSION,
  };
}

async function geocode(doFetch: typeof fetch, address: string): Promise<GeoPoint | null> {
  const url = `${NOMINATIM}?format=jsonv2&limit=1&q=${encodeURIComponent(address)}`;
  const res = await request(doFetch, url);
  if (res.status === 429) throw new RateLimitError();
  if (!res.ok) throw new Error(`Geocoding failed (HTTP ${res.status}).`);
  const body = (await res.json()) as { lat?: string; lon?: string }[];
  const hit = Array.isArray(body) ? body[0] : undefined;
  const lat = hit ? Number(hit.lat) : NaN;
  const lon = hit ? Number(hit.lon) : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

async function osrm(doFetch: typeof fetch, profile: string, origin: GeoPoint, destination: GeoPoint): Promise<ModeResult> {
  const url = `${OSRM}/${profile}/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false`;
  const res = await request(doFetch, url);
  if (res.status === 429) throw new RateLimitError();
  if (classifyHttpFailure(res.status) === "transient") throw new Error(`Routing failed (HTTP ${res.status}).`);
  if (!res.ok) return { kind: "not-available" };
  const body = (await res.json()) as { code?: string; routes?: { duration?: number; distance?: number }[] };
  const route = body.routes?.[0];
  if (body.code !== "Ok" || typeof route?.duration !== "number" || typeof route.distance !== "number") return { kind: "not-available" };
  return { kind: "ok", minutes: Math.max(1, Math.round(route.duration / 60)), miles: roundMiles(route.distance / METERS_PER_MILE), distanceKind: "route" };
}

interface ProxyMode { minutes?: number; miles?: number }
interface ProxyBody {
  origin?: { lat?: number; lon?: number };
  straightLineMiles?: number;
  modes?: Partial<Record<TransportMode, ProxyMode | null>>;
  attribution?: string[];
}

async function fromProxy(doFetch: typeof fetch, proxy: string, address: string, now: Date, reference: GeoPoint): Promise<Commute> {
  const url = `${proxy.replace(/\/$/, "")}/commute?address=${encodeURIComponent(address)}`;
  const res = await request(doFetch, url);
  if (res.status === 429) throw new RateLimitError();
  if (res.status === 404) return { kind: "address-not-found", referencePointVersion: REFERENCE_POINT_VERSION };
  if (!res.ok) throw new Error(`Commute service failed (HTTP ${res.status}).`);
  const body = (await res.json()) as ProxyBody;
  const lat = Number(body.origin?.lat);
  const lon = Number(body.origin?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { kind: "address-not-found", referencePointVersion: REFERENCE_POINT_VERSION };
  const origin = { lat, lon };
  const mode = (id: TransportMode): ModeResult => {
    const row = body.modes?.[id];
    if (!row || typeof row.minutes !== "number" || typeof row.miles !== "number") return { kind: "not-available" };
    return { kind: "ok", minutes: row.minutes, miles: row.miles, distanceKind: "route" };
  };
  return {
    kind: "ok",
    origin,
    straightLineMiles: typeof body.straightLineMiles === "number" ? body.straightLineMiles : roundMiles(haversineMiles(origin, reference)),
    modes: { walk: mode("walk"), bike: mode("bike"), car: mode("car"), bus: mode("bus") },
    transitDeparture: nextWeekdayDeparture(now),
    attribution: body.attribution?.length ? body.attribution : ["Routes from the housing-match commute service."],
    providerId: "commute-proxy",
    referencePointVersion: REFERENCE_POINT_VERSION,
  };
}

function roundMiles(miles: number): number {
  return Math.round(miles * 100) / 100;
}
