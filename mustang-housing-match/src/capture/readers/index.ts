import { detectSource } from "@/core/supportedPage";
import { dedupeFloorPlans } from "./floorPlans";
import { readApartments } from "./apartments";
import { readCraigslist } from "./craigslist";
import { readRedfin } from "./redfin";
import { readZillow } from "./zillow";
import type { RawCapture } from "./types";

export type { RawCapture } from "./types";

/** Captures the Listing Facts of the page. Never throws: failures come back as warnings. */
export function capturePage(doc: Document, url: string): RawCapture {
  const detected = detectSource(url);
  if (!detected) return { url, title: doc.title, source: "unsupported", warnings: [] };
  try {
    switch (detected.source) {
      case "zillow":
        return finishCapture(readZillow(doc, url, detected.kind === "building" ? "building" : "home"));
      case "craigslist":
        return finishCapture(readCraigslist(doc, url));
      case "apartments":
        return finishCapture(readApartments(doc, url));
      case "redfin":
        return finishCapture(readRedfin(doc, url));
    }
  } catch (e) {
    return { url, title: doc.title, source: detected.source, kind: detected.kind, warnings: [`Capture failed: ${e instanceof Error ? e.message : String(e)}`] };
  }
}

/** Collapse floor plans that the page listed more than once. One remaining plan is applied to the listing. */
function finishCapture(raw: RawCapture): RawCapture {
  if (!raw.floorPlans?.length) return raw;
  const floorPlans = dedupeFloorPlans(raw.floorPlans);
  if (floorPlans.length <= 1) {
    const facts = raw.facts && floorPlans[0] ? { ...raw.facts, ...floorPlans[0].facts } : raw.facts;
    const rest = { ...raw };
    delete rest.floorPlans;
    return { ...rest, facts };
  }
  return { ...raw, floorPlans };
}
