import type { Preferences } from "@/core/domain";
import { pdfDocument } from "@/core/report/pdf";
import type { CompareView } from "./compareView";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** Plain-text lines for the downloadable comparison. Same facts as the on-screen report. */
export function comparisonReportLines(view: CompareView, prefs: Preferences): string[] {
  const lines = [
    "Mustang Housing Match",
    "Comparison report",
    "For your notes only. Amounts are monthly estimates per person.",
    "Confirm prices, availability, and lease terms with the landlord.",
    "",
  ];
  if (view.verdict) lines.push(view.verdict.title, view.verdict.body, "");
  for (const column of view.columns) {
    const best = column.saved.id === view.leaderId ? " (best fit)" : "";
    lines.push(
      `${column.shortName}${best}`,
      `Address: ${column.saved.listing.title}`,
      `Source: ${column.source}`,
      `Link: ${column.sourceUrl ?? "Not listed"}`,
      `Rent: ${column.rent}`,
      `Beds / baths: ${column.bedsBaths}`,
      `Square feet: ${column.sqft}`,
      `Estimated total / month: ${column.total === null ? "Not listed" : money(column.total)}`,
      `Distance: ${column.miles === null ? "Not available" : `${column.miles.toFixed(1)} miles`}`,
      `Commute (${prefs.transportMode}): ${column.minutes === null ? "Not available" : `${Math.round(column.minutes)} min`}`,
      `Fit score: ${column.result.score} of 100 (${column.band})`,
      `Score breakdown: ${column.scoreBreakdown}`,
      `Lease: ${column.lease}`,
      `Deposit: ${column.deposit}`,
      `Application fee: ${column.applicationFee}`,
      `Notes: ${column.notes}`,
      "",
    );
  }
  return lines;
}

export function comparisonPdf(view: CompareView, prefs: Preferences): Uint8Array {
  return pdfDocument(comparisonReportLines(view, prefs));
}

export function downloadComparison(view: CompareView, prefs: Preferences): void {
  const bytes = comparisonPdf(view, prefs);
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
