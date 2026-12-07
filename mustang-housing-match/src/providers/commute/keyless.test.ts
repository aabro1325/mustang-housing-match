import { describe, expect, it } from "vitest";
import { keylessCommuteProvider } from "./keyless";

const now = new Date("2026-11-16T16:00:00Z");

function route(minutes: number, miles: number) {
  return JSON.stringify({ code: "Ok", routes: [{ duration: minutes * 60, distance: miles * 1609.344 }] });
}

describe("keylessCommuteProvider", () => {
  it("uses routed walk, bike, and driving times and leaves bus unavailable", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("nominatim")) return new Response(JSON.stringify([{ lat: "35.2828", lon: "-120.6596" }]), { status: 200 });
      if (url.includes("/routed-foot/")) return new Response(route(22, 1.4), { status: 200 });
      if (url.includes("/routed-bike/")) return new Response(route(8, 1.5), { status: 200 });
      if (url.includes("/routed-car/")) return new Response(route(5, 1.6), { status: 200 });
      return new Response("nope", { status: 500 });
    }) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl, minGapMs: 0 }).lookup("999 Higuera St, San Luis Obispo, CA", { now });
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.modes.walk).toMatchObject({ kind: "ok", minutes: 22, distanceKind: "route" });
    expect(result.modes.bike).toMatchObject({ kind: "ok", distanceKind: "route" });
    expect(result.modes.car).toMatchObject({ kind: "ok", distanceKind: "route" });
    expect(result.modes.bus).toEqual({ kind: "not-available" });
    expect(result.straightLineMiles).toBeGreaterThan(0);
    expect(result.attribution.join(" ")).toMatch(/OpenStreetMap/);
    expect(result.attribution.join(" ")).not.toMatch(/doubled/);
    expect(urls.some((url) => url.includes("routing.openstreetmap.de/routed-foot/"))).toBe(true);
    expect(urls.some((url) => url.includes("routing.openstreetmap.de/routed-bike/"))).toBe(true);
    expect(urls.some((url) => url.includes("routing.openstreetmap.de/routed-car/"))).toBe(true);
    expect(urls.join(" ")).not.toContain("project-osrm.org");
  });

  it("hides walk and bike when a router repeats the driving duration and distance", async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("nominatim")) return new Response(JSON.stringify([{ lat: "35.2828", lon: "-120.6596" }]), { status: 200 });
      return new Response(route(5, 1.83), { status: 200 });
    }) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl, minGapMs: 0 }).lookup("870 Foothill Blvd, San Luis Obispo", { now });
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.modes.car).toMatchObject({ kind: "ok", minutes: 5 });
    expect(result.modes.walk).toEqual({ kind: "not-available" });
    expect(result.modes.bike).toEqual({ kind: "not-available" });
    expect(result.modes.bus).toEqual({ kind: "not-available" });
  });

  it("does not invent times when routing fails", async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("nominatim")) return new Response(JSON.stringify([{ lat: "35.2828", lon: "-120.6596" }]), { status: 200 });
      return new Response("nope", { status: 503 });
    }) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl, minGapMs: 0 }).lookup("999 Higuera St, San Luis Obispo", { now });
    expect(result.kind).toBe("transient-failure");
  });

  it("reports rate limits without caching a fake success", async () => {
    const fetchImpl = (async () => new Response("slow", { status: 429 })) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl, minGapMs: 0 }).lookup("870 Foothill Blvd, San Luis Obispo", { now });
    expect(result.kind).toBe("transient-failure");
    if (result.kind === "transient-failure") expect(result.message).toMatch(/rate-limiting/i);
  });

  it("reports an unknown address when geocoding finds nothing", async () => {
    const fetchImpl = (async () => new Response("[]", { status: 200 })) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl, minGapMs: 0 }).lookup("1 Nowhere Lane, San Luis Obispo", { now });
    expect(result.kind).toBe("address-not-found");
  });

  it("accepts a transit time only when a proxy returns one", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({
      origin: { lat: 35.28, lon: -120.66 },
      straightLineMiles: 1.1,
      modes: { walk: { minutes: 20, miles: 1.3 }, bike: null, car: { minutes: 6, miles: 1.4 }, bus: { minutes: 18, miles: 1.5 } },
      attribution: ["Campus routing proxy"],
    }), { status: 200 })) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl, proxy: "https://commute.example.test", minGapMs: 0 }).lookup("870 Foothill Blvd", { now });
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.providerId).toBe("commute-proxy");
    expect(result.modes.bus).toMatchObject({ kind: "ok", minutes: 18, distanceKind: "route" });
    expect(result.modes.bike).toEqual({ kind: "not-available" });
  });
});
