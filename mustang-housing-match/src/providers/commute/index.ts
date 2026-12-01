import type { CommuteProvider } from "../../core/commute/provider";
import { fixtureCommuteProvider } from "./fixture";
import { keylessCommuteProvider } from "./keyless";

export interface CommuteEnv {
  VITE_COMMUTE_PROVIDER?: string;
  /** "off" skips Nominatim and OSRM. Known San Luis Obispo streets still get a distance estimate. */
  VITE_COMMUTE_NETWORK?: string;
  /** Ignored. Kept so an old env file that still names these does not get compiled into a request. */
  VITE_ORS_API_KEY?: string;
  VITE_TRANSITLAND_API_KEY?: string;
}

export interface CommuteDeps {
  fetch: typeof fetch;
}

/**
 * `fixture` is the deterministic offline provider used by unit tests.
 * Anything else (`keyless`, and the old `live` setting) looks up a commute with no API key:
 * an offline distance estimate for known streets, otherwise OpenStreetMap geocoding and routing.
 */
export function createCommuteProvider(env: CommuteEnv, deps: CommuteDeps): CommuteProvider {
  if (!env.VITE_COMMUTE_PROVIDER || env.VITE_COMMUTE_PROVIDER === "fixture") return fixtureCommuteProvider();
  return keylessCommuteProvider({ fetch: deps.fetch, network: env.VITE_COMMUTE_NETWORK !== "off" });
}

export { fixtureCommuteProvider } from "./fixture";
export { keylessCommuteProvider } from "./keyless";
