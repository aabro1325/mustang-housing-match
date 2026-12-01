import { describe, it, expect } from "vitest";
import { createCommuteProvider } from "./index";

const f = (async () => new Response("{}")) as unknown as typeof fetch;

describe("createCommuteProvider", () => {
  it("defaults to the fixture unless the build asks for keyless lookups", () => {
    expect(createCommuteProvider({}, { fetch: f }).id).toBe("fixture");
    expect(createCommuteProvider({ VITE_COMMUTE_PROVIDER: "fixture" }, { fetch: f }).id).toBe("fixture");
  });

  it("does not read API keys and still returns a commute for a known street", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response("{}", { status: 500 });
    }) as unknown as typeof fetch;
    const provider = createCommuteProvider({
      VITE_COMMUTE_PROVIDER: "keyless",
      VITE_COMMUTE_NETWORK: "off",
      VITE_ORS_API_KEY: "should-not-be-sent",
      VITE_TRANSITLAND_API_KEY: "should-not-be-sent",
    }, { fetch: fetchImpl });
    expect(provider.id).toBe("keyless");
    const result = await provider.lookup("870 Foothill Blvd, San Luis Obispo", { now: new Date("2026-11-16T16:00:00Z") });
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.modes.bike.kind).toBe("ok");
      expect(result.modes.bus.kind).toBe("ok");
      expect(result.attribution.join(" ")).toMatch(/No API key/);
    }
    expect(calls).toBe(0);
  });

  it("treats the old live setting as keyless so a build with no keys still works", () => {
    expect(createCommuteProvider({ VITE_COMMUTE_PROVIDER: "live" }, { fetch: f }).id).toBe("keyless");
  });
});
