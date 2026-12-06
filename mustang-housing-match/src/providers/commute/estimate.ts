import type { Commute, GeoPoint, ModeResult, TransportMode } from "../../core/domain";
import { CAMPUS_REFERENCE_POINT, REFERENCE_POINT_VERSION } from "../../core/commute/referencePoint";
import { haversineMiles, nextWeekdayDeparture } from "../../core/commute/provider";

const ROAD_FACTOR = 1.3;
const SPEEDS_MPH: Record<Exclude<TransportMode, "bus">, number> = { walk: 3, bike: 10, car: 25 };
const CAR_PARKING_MINUTES = 3;

function mode(miles: number, mph: number, extraMinutes = 0): ModeResult {
  return { kind: "ok", minutes: Math.round((miles / mph) * 60) + extraMinutes, miles: Math.round(miles * 100) / 100, distanceKind: "estimate" };
}

/** Distance-based walk, bike, bus, and driving times. Bus is driving time × 2 + 10 minutes. */
export function estimateCommute(origin: GeoPoint, now: Date, attribution: string[], providerId: string, referencePoint: GeoPoint = CAMPUS_REFERENCE_POINT): Commute {
  const miles = haversineMiles(origin, referencePoint) * ROAD_FACTOR;
  const car = mode(miles, SPEEDS_MPH.car, CAR_PARKING_MINUTES);
  const bus: ModeResult = car.kind === "ok" ? { kind: "ok", minutes: car.minutes * 2 + 10, miles: car.miles, distanceKind: "estimate" } : { kind: "not-available" };
  return {
    kind: "ok",
    origin,
    straightLineMiles: Math.round(haversineMiles(origin, referencePoint) * 100) / 100,
    modes: { walk: mode(miles, SPEEDS_MPH.walk), bike: mode(miles, SPEEDS_MPH.bike), car, bus },
    transitDeparture: nextWeekdayDeparture(now),
    attribution,
    providerId,
    referencePointVersion: REFERENCE_POINT_VERSION,
  };
}

export function busFromCar(car: ModeResult): ModeResult {
  return car.kind === "ok" ? { kind: "ok", minutes: car.minutes * 2 + 10, miles: car.miles, distanceKind: "estimate" } : { kind: "not-available" };
}
