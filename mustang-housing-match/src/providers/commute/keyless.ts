import type { Commute, GeoPoint, ModeResult, TransportMode } from "../../core/domain";
import { CAMPUS_REFERENCE_POINT, REFERENCE_POINT_VERSION } from "../../core/commute/referencePoint";
import { classifyHttpFailure, haversineMiles, nextWeekdayDeparture, type CommuteProvider } from "../../core/commute/provider";

const NOMINATIM = "https://nominatim.openstreetmap.org/search";
/**
 * FOSSGIS runs a separate OSRM instance per profile. The public demo at
 * router.project-osrm.org only has a car graph, so its foot and bike URLs repeat the drive.
 * https://fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/ : at most one routing
 * request per second, an identifying User-Agent when the browser allows one, and OpenStreetMap attribution.
 */
const FOSSGIS: Record<Exclude<TransportMode, "bus">, string> = {
  walk: "https://routing.openstreetmap.de/routed-foot/route/v1/foot",
  bike: "https://routing.openstreetmap.de/routed-bike/route/v1/bike",
  car: "https://routing.openstreetmap.de/routed-car/route/v1/driving",
};
const METERS_PER_MILE = 1609.344;
const ROUTE_GAP_MS = 1100;
const APP_USER_AGENT = "MustangHousingMatch/1.2.1 (Cal Poly student project; https://github.com/aabro1325/mustang-housing-match)";

const ROUTE_NOTE = "Walk, bike, and driving routes from the FOSSGIS routing server and OpenStreetMap. Data © OpenStreetMap contributors (ODbL). Straight-line distance is not a route. Bus itineraries are not available without a transit service.";
const RATE_LIMIT = "The routing service is rate-limiting requests. Wait a moment, then retry. No travel time was invented.";

export interface KeylessOptions {
  fetch: typeof fetch;
  /** Base URL of a dev-hosted proxy. When set, the extension does not call Nominatim or the FOSSGIS routers directly. */
  proxy?: string;
  referencePoint?: GeoPoint;
  /** Gap between routing requests. Defaults to the FOSSGIS one-request-per-second limit. Tests pass 0. */
  minGapMs?: number;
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
  const gapMs = opts.minGapMs ?? ROUTE_GAP_MS;
  let lastRequestAt = 0;
  const pacedFetch: typeof fetch = async (input, init) => {
    const wait = lastRequestAt + gapMs - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    return opts.fetch(input, init);
  };
  return {
    id: proxy ? "commute-proxy" : "osm",
    async lookup(address, { now }): Promise<Commute> {
      try {
        if (proxy) return await fromProxy(pacedFetch, proxy, address, now, reference);
        return await fromPublicOsm(pacedFetch, address, now, reference);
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
      // Chromium drops a page-set User-Agent. A normal browser UA still meets the FOSSGIS "unmodified browser" rule.
      doFetch(url, { headers: { Accept: "application/json", "User-Agent": APP_USER_AGENT } }),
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
  // One at a time. FOSSGIS allows one routing request per second and one connection from a script.
  const walk = await osrm(doFetch, FOSSGIS.walk, origin, reference);
  const bike = await osrm(doFetch, FOSSGIS.bike, origin, reference);
  const car = await osrm(doFetch, FOSSGIS.car, origin, reference);
  return {
    kind: "ok",
    origin,
    straightLineMiles,
    modes: withoutCopiedNonCarModes({ walk, bike, car }),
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

async function osrm(doFetch: typeof fetch, base: string, origin: GeoPoint, destination: GeoPoint): Promise<MeasuredMode> {
  const url = `${base}/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false`;
  const res = await request(doFetch, url);
  if (res.status === 429) throw new RateLimitError();
  if (classifyHttpFailure(res.status) === "transient") throw new Error(`Routing failed (HTTP ${res.status}).`);
  if (!res.ok) return { result: { kind: "not-available" }, signature: null };
  const body = (await res.json()) as { code?: string; routes?: { duration?: number; distance?: number }[] };
  const route = body.routes?.[0];
  if (body.code !== "Ok" || typeof route?.duration !== "number" || typeof route.distance !== "number") return { result: { kind: "not-available" }, signature: null };
  return {
    result: { kind: "ok", minutes: Math.max(1, Math.round(route.duration / 60)), miles: roundMiles(route.distance / METERS_PER_MILE), distanceKind: "route" },
    signature: `${route.duration}|${route.distance}`,
  };
}

interface MeasuredMode { result: ModeResult; signature: string | null }

/**
 * A car-only server answers foot and bike with the driving route. Identical duration and
 * distance means that copy. Keep the car result and mark the copied non-car modes Not available.
 */
function withoutCopiedNonCarModes(measured: { walk: MeasuredMode; bike: MeasuredMode; car: MeasuredMode }): Record<TransportMode, ModeResult> {
  const counts = new Map<string, number>();
  for (const mode of [measured.walk, measured.bike, measured.car]) {
    if (mode.signature) counts.set(mode.signature, (counts.get(mode.signature) ?? 0) + 1);
  }
  const keep = (mode: MeasuredMode): ModeResult =>
    mode.signature && (counts.get(mode.signature) ?? 0) > 1 ? { kind: "not-available" } : mode.result;
  return { walk: keep(measured.walk), bike: keep(measured.bike), car: measured.car.result, bus: { kind: "not-available" } };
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
  const mode = (id: TransportMode): MeasuredMode => {
    const row = body.modes?.[id];
    if (!row || typeof row.minutes !== "number" || typeof row.miles !== "number") return { result: { kind: "not-available" }, signature: null };
    return { result: { kind: "ok", minutes: row.minutes, miles: row.miles, distanceKind: "route" }, signature: `${row.minutes}|${row.miles}` };
  };
  const measured = { walk: mode("walk"), bike: mode("bike"), car: mode("car") };
  const modes = withoutCopiedNonCarModes(measured);
  const bus = mode("bus").result;
  return {
    kind: "ok",
    origin,
    straightLineMiles: typeof body.straightLineMiles === "number" ? body.straightLineMiles : roundMiles(haversineMiles(origin, reference)),
    modes: { ...modes, bus },
    transitDeparture: nextWeekdayDeparture(now),
    attribution: body.attribution?.length ? body.attribution : ["Routes from the housing-match commute service."],
    providerId: "commute-proxy",
    referencePointVersion: REFERENCE_POINT_VERSION,
  };
}

function roundMiles(miles: number): number {
  return Math.round(miles * 100) / 100;
}
