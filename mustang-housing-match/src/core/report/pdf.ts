/** A small text-only PDF. No images, no compression, no third-party library. */

function ascii(text: string): string {
  return text.replace(/[^\x09\x20-\x7E]/g, " ");
}

function escapePdfText(text: string): string {
  return ascii(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrap(line: string, width = 90): string[] {
  const clean = ascii(line).replace(/\t/g, " ");
  if (clean.length <= width) return [clean];
  const out: string[] = [];
  let rest = clean;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(" ", width);
    if (cut < 30) cut = width;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  out.push(rest);
  return out;
}

function pageStream(lines: string[]): string {
  const commands = ["BT", "/F1 11 Tf", "54 750 Td", "14 TL"];
  lines.forEach((line, index) => {
    const text = `(${escapePdfText(line)})`;
    commands.push(index === 0 ? `${text} Tj` : `${text} '`);
  });
  commands.push("ET");
  const stream = commands.join("\n");
  return `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
}

/** Build a multi-page Helvetica PDF. The bytes start with %PDF and are non-empty. */
export function pdfDocument(lines: string[]): Uint8Array {
  const wrapped = lines.flatMap((line) => wrap(line));
  const pageLines: string[][] = [];
  const pageSize = 46;
  for (let i = 0; i < Math.max(wrapped.length, 1); i += pageSize) {
    pageLines.push(wrapped.slice(i, i + pageSize));
  }
  if (pageLines.length === 0) pageLines.push([""]);

  const fontId = 3 + pageLines.length * 2;
  const kids = pageLines.map((_, index) => `${3 + index * 2} 0 R`).join(" ");
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pageLines.length} >>`,
  ];
  pageLines.forEach((linesOnPage, index) => {
    const pageId = 3 + index * 2;
    const contentId = pageId + 1;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`);
    objects.push(pageStream(linesOnPage.length ? linesOnPage : [""]));
  });
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  let out = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n`;
  out += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}
