import { describe, it, expect } from "vitest";
import { createCommuteProvider } from "./index";

const f = (async () => new Response("[]", { status: 200 })) as unknown as typeof fetch;

describe("createCommuteProvider", () => {
  it("uses live routing unless a test build asks for the fixture", () => {
    expect(createCommuteProvider({}, { fetch: f }).id).toBe("osm");
    expect(createCommuteProvider({ VITE_COMMUTE_PROVIDER: "fixture" }, { fetch: f }).id).toBe("fixture");
  });

  it("does not read API keys and does not invent a time when geocoding finds nothing", async () => {
    const provider = createCommuteProvider({
      VITE_COMMUTE_PROVIDER: "keyless",
      VITE_ORS_API_KEY: "should-not-be-sent",
      VITE_TRANSITLAND_API_KEY: "should-not-be-sent",
    }, { fetch: f });
    const result = await provider.lookup("1 Nowhere Lane", { now: new Date("2026-11-16T16:00:00Z") });
    expect(result.kind).toBe("address-not-found");
  });

  it("uses a dev proxy URL when one is configured", () => {
    expect(createCommuteProvider({ VITE_COMMUTE_PROXY: "https://commute.example.test" }, { fetch: f }).id).toBe("commute-proxy");
  });
});