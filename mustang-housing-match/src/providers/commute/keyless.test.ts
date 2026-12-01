import { describe, expect, it } from "vitest";
import { keylessCommuteProvider } from "./keyless";

const now = new Date("2026-11-16T16:00:00Z");

describe("keylessCommuteProvider", () => {
  it("geocodes an unknown address and uses street routes when the network answers", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("nominatim")) {
        return new Response(JSON.stringify([{ lat: "35.2828", lon: "-120.6596" }]), { status: 200 });
      }
      return new Response(JSON.stringify({ code: "Ok", routes: [{ duration: 600, distance: 2414 }] }), { status: 200 });
    }) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl }).lookup("999 Higuera St, San Luis Obispo, CA", { now });
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.modes.walk).toMatchObject({ kind: "ok", minutes: 10 });
    expect(result.modes.bus.kind).toBe("ok");
    if (result.modes.bus.kind === "ok" && result.modes.car.kind === "ok") {
      expect(result.modes.bus.minutes).toBe(result.modes.car.minutes * 2 + 10);
    }
    expect(urls.some((u) => u.includes("nominatim.openstreetmap.org"))).toBe(true);
    expect(urls.some((u) => u.includes("router.project-osrm.org"))).toBe(true);
    expect(urls.join(" ")).not.toMatch(/openrouteservice|transit\.land|api_key|apikey/i);
  });

  it("falls back to a distance estimate when routing fails", async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("nominatim")) return new Response(JSON.stringify([{ lat: "35.2828", lon: "-120.6596" }]), { status: 200 });
      return new Response("nope", { status: 503 });
    }) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl }).lookup("999 Higuera St, San Luis Obispo", { now });
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") expect(result.attribution.join(" ")).toMatch(/Street routing was unavailable/);
  });

  it("reports an unknown address when geocoding finds nothing", async () => {
    const fetchImpl = (async () => new Response("[]", { status: 200 })) as typeof fetch;
    const result = await keylessCommuteProvider({ fetch: fetchImpl }).lookup("1 Nowhere Lane, San Luis Obispo", { now });
    expect(result.kind).toBe("address-not-found");
  });
});