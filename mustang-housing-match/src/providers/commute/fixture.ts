import type { Commute, GeoPoint } from "../../core/domain";
import { CAMPUS_REFERENCE_POINT, REFERENCE_POINT_VERSION } from "../../core/commute/referencePoint";
import type { CommuteProvider } from "../../core/commute/provider";
import { estimateCommute } from "./estimate";

/** Real San Luis Obispo street addresses with approximate coordinates; "1 nowhere lane" deliberately fails. */
const GEOCODES: Record<string, GeoPoint> = {
  "870 foothill blvd": { lat: 35.2962, lon: -120.6698 },
  "124 hathway ave": { lat: 35.2977, lon: -120.6618 },
  "1150 chorro st": { lat: 35.2804, lon: -120.6631 },
  "1453 lizzie st": { lat: 35.2721, lon: -120.6489 },
  "1 grand ave": { lat: 35.3004, lon: -120.6580 },
  "555 ramona dr": { lat: 35.2983, lon: -120.6735 },
  "1050 foothill blvd": { lat: 35.2965, lon: -120.6730 },
  "790 santa rosa st": { lat: 35.2796, lon: -120.6617 },
  "1234 monterey st": { lat: 35.2843, lon: -120.6572 },
  "2 tank farm rd": { lat: 35.2475, lon: -120.6577 },
  "3100 broad st": { lat: 35.2607, lon: -120.6530 },
  "1 mustang way": { lat: 35.3086, lon: -120.6610 },
  "610 california blvd": { lat: 35.2865, lon: -120.6610 },
  "791 orcutt rd": { lat: 35.2672, lon: -120.6435 },
  "123 mustang way": { lat: 35.2910, lon: -120.6624 },
};

/** Lowercase, strip punctuation, keep only the house number and street (drop city, state, zip after the first comma). */
export function normalizeFixtureAddress(address: string): string {
  const street = address.split(",")[0] ?? address;
  return street.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

export function fixtureCommuteProvider(referencePoint: GeoPoint = CAMPUS_REFERENCE_POINT): CommuteProvider {
  return {
    id: "fixture",
    async lookup(address, { now }): Promise<Commute> {
      const delayMs = Number((globalThis as { __MHM_COMMUTE_DELAY_MS?: number }).__MHM_COMMUTE_DELAY_MS ?? 0);
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      const origin = GEOCODES[normalizeFixtureAddress(address)];
      if (!origin) return { kind: "address-not-found", referencePointVersion: REFERENCE_POINT_VERSION };
      const estimated = estimateCommute(origin, now, ["Fixture data (no live lookup)"], "fixture", referencePoint);
      if (estimated.kind !== "ok") return estimated;
      // Test doubles treat these numbers as an already-known route. The product build does not use this provider.
      for (const mode of ["walk", "bike", "bus", "car"] as const) {
        const row = estimated.modes[mode];
        if (row.kind === "ok") row.distanceKind = "route";
      }
      return estimated;
    },
  };
}

export { GEOCODES as KNOWN_SLO_GEOCODES };
