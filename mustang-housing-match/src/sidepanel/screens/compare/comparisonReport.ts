import { CATEGORIES, type Preferences } from "@/core/domain";
import { pdfDocument } from "@/core/report/pdf";
import type { CompareView } from "./compareView";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

const RANK_POINTS = [40, 30, 20, 10];
const CRITERION: Record<(typeof CATEGORIES)[number], string> = {
  cost: "Monthly budget", commute: "Commute time", lease: "Lease length", amenities: "Amenities",
};

/** Plain-text lines for the downloadable comparison. Notes are included only when the student asks. */
export function comparisonReportLines(view: CompareView, prefs: Preferences, includeNotes = false, generatedAt = ""): string[] {
  const ranks = [...CATEGORIES].sort((a, b) => prefs.priorities[a] - prefs.priorities[b])
    .map((c) => `${CRITERION[c]} (${RANK_POINTS[prefs.priorities[c] - 1]} points)`);
  const lines = [
    "Mustang Housing Match",
    "Comparison report",
    generatedAt ? `Generated: ${generatedAt}` : "Generated from this browser.",
    "Scores reflect the preferences of the person who created this report.",
    "Amounts are monthly estimates per person. Confirm details with the landlord.",
    `Priorities: ${ranks.join("; ")}`,
    "",
  ];
  if (view.verdict) lines.push(view.verdict.title, view.verdict.body, "");
  for (const column of view.columns) {
    const facts = column.saved.listing.facts;
    const amenity = (id: keyof typeof facts.amenities) => facts.amenities[id].value === true ? "Yes" : facts.amenities[id].value === false ? "No" : "Not listed";
    const straight = column.saved.commute?.kind === "ok" && column.saved.commute.straightLineMiles != null
      ? `${column.saved.commute.straightLineMiles.toFixed(1)} miles straight-line (not a route)`
      : "Not available";
    const best = column.saved.id === view.leaderId ? " (best fit)" : "";
    const benefits = column.result.benefits.map((b) => b.text).join("; ") || "None";
    const watch = column.result.watchOuts.map((w) => w.text).join("; ") || "None";
    lines.push(
      `${column.shortName}${best}`,
      `Address: ${column.saved.listing.title}`,
      `Source: ${column.source}`,
      `Link: ${column.sourceUrl ?? "Not listed"}`,
      `Status: ${column.saved.status}`,
      `Rent: ${column.rent}`,
      `Beds / baths: ${column.bedsBaths}`,
      `Square feet: ${column.sqft}`,
      `Lease: ${column.lease}`,
      `Furnishing: ${amenity("furnished")}`,
      `Parking: ${amenity("parking")} (${column.parking})`,
      `Laundry: ${amenity("laundry")}`,
      `Pets: ${amenity("pets")}`,
      `Utilities included: ${amenity("utilitiesIncluded")} (${column.utilities})`,
      `Estimated total / month: ${column.total === null ? "Not listed" : money(column.total)}`,
      `Deposit: ${column.deposit}`,
      `Application fee: ${column.applicationFee}`,
      `Route distance (${prefs.transportMode}): ${column.miles === null ? "Not available" : `${column.miles.toFixed(1)} miles`}`,
      `Straight-line distance: ${straight}`,
      `Commute (${prefs.transportMode}): ${column.minutes === null ? "Not available" : `${Math.round(column.minutes)} min`}`,
      `Walk / bike / bus / drive: ${modeLine(column, "walk")}, ${modeLine(column, "bike")}, ${modeLine(column, "bus")}, ${modeLine(column, "car")}`,
      `Fit score: ${prefs.prioritiesConfirmed ? `${column.result.score} of 100 (${column.band})` : "Not scored until priorities are confirmed"}`,
      `Score breakdown: ${column.scoreBreakdown}`,
      `Benefits: ${benefits}`,
      `Watch-outs: ${watch}`,
      includeNotes ? `Notes: ${column.notes}` : "Notes: not included",
      "",
    );
  }
  lines.push("End of report.");
  return lines;
}

function modeLine(column: CompareView["columns"][number], mode: "walk" | "bike" | "bus" | "car"): string {
  const commute = column.saved.commute;
  if (!commute || commute.kind !== "ok") return `${mode} not available`;
  const row = commute.modes[mode];
  if (row.kind !== "ok" || row.distanceKind !== "route") return `${mode} not available`;
  return `${mode} ${Math.round(row.minutes)} min, ${row.miles.toFixed(1)} mi`;
}

export function comparisonPdf(view: CompareView, prefs: Preferences, includeNotes = false): Uint8Array {
  return pdfDocument(comparisonReportLines(view, prefs, includeNotes, new Date().toISOString().slice(0, 10)));
}

export function comparisonSummary(view: CompareView, prefs: Preferences, includeNotes = false): string {
  return comparisonReportLines(view, prefs, includeNotes, new Date().toISOString().slice(0, 10)).join("\n");
}

export function downloadComparison(view: CompareView, prefs: Preferences, includeNotes = false): void {
  const bytes = comparisonPdf(view, prefs, includeNotes);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "mustang-housing-comparison.pdf";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
