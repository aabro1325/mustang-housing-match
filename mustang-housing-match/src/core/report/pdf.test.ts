import { describe, expect, it } from "vitest";
import { pdfDocument } from "./pdf";

describe("pdfDocument", () => {
  it("produces a non-empty PDF that contains the report text", () => {
    const bytes = pdfDocument([
      "Mustang Housing Match",
      "Rent: $1,250",
      "Beds / baths: 3 bd / 2 ba",
      "Square feet: 1,180 sq ft",
      "Score breakdown: Cost 40/40",
      "Notes: Quiet street",
      "Link: https://example.test/listing",
    ]);
    expect(bytes.byteLength).toBeGreaterThan(400);
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text).toContain("Rent: $1,250");
    expect(text).toContain("1,180 sq ft");
    expect(text).toContain("Quiet street");
    expect(text).toContain("%%EOF");
  });
});