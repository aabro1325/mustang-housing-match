import type { CommuteProvider } from "../../core/commute/provider";
import { fixtureCommuteProvider } from "./fixture";
import { keylessCommuteProvider } from "./keyless";

export interface CommuteEnv {
  VITE_COMMUTE_PROVIDER?: string;
  /** Optional https base of a dev-hosted commute proxy. Not a secret. */
  VITE_COMMUTE_PROXY?: string;
  /** Ignored. A value here must stay empty so it is never sent. */
  VITE_ORS_API_KEY?: string;
  VITE_TRANSITLAND_API_KEY?: string;
}

export interface CommuteDeps {
  fetch: typeof fetch;
}

/**
 * `fixture` is the deterministic offline provider used by unit tests. Its times are estimates and are not shown as live routes.
 * Every other setting looks up real routes. No student key is read. Bus stays unavailable unless a proxy returns it.
 */
export function createCommuteProvider(env: CommuteEnv, deps: CommuteDeps): CommuteProvider {
  if (env.VITE_COMMUTE_PROVIDER === "fixture") return fixtureCommuteProvider();
  return keylessCommuteProvider({ fetch: deps.fetch, proxy: env.VITE_COMMUTE_PROXY });
}

export { fixtureCommuteProvider } from "./fixture";
export { keylessCommuteProvider } from "./keyless";
