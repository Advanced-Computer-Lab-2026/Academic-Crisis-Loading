// Builds a small PDF listing a club important events. No library needed (same approach as the
// transcript PDF): a few PDF objects written by hand, Helvetica text, A4 page.

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 56;

// PDF strings use Latin-1: anything else becomes "?" so the file never breaks.
function pdfText(value) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

// Splits long text into lines that fit the page (Helvetica is about 0.5 x size per character).
function wrap(text, size, width) {
  const maxChars = Math.max(10, Math.floor(width / (size * 0.5)));
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if ((line + " " + word).length <= maxChars) line += " " + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

export function formatEventDate(date) {
  const d = new Date(date);
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

// events: [{ name, date }]
export function buildClubEventsPdf({ clubName, termName, events }) {
  const lines = []; // { text, size, bold, gapBefore }
  lines.push({ text: `${clubName}`, size: 20, bold: true, gap: 0 });
  lines.push({ text: "Important events", size: 14, bold: false, gap: 6 });
  if (termName) lines.push({ text: termName, size: 11, bold: false, gap: 4 });

  if (!events.length) {
    lines.push({ text: "No events have been added yet.", size: 11, bold: false, gap: 24 });
  }
  const sorted = [...events].sort((a, b) => new Date(a.date) - new Date(b.date));
  for (const e of sorted) {
    lines.push({ text: formatEventDate(e.date), size: 11, bold: true, gap: 18 });
    for (const part of wrap(e.name, 11, PAGE_W - MARGIN * 2)) {
      lines.push({ text: part, size: 11, bold: false, gap: 4 });
    }
  }

  // Lay the lines out on pages.
  const pages = [[]];
  let y = PAGE_H - MARGIN;
  for (const line of lines) {
    const step = line.size + line.gap;
    if (y - step < MARGIN) { pages.push([]); y = PAGE_H - MARGIN; }
    y -= step;
    pages[pages.length - 1].push({ ...line, y });
  }

  // Objects: 1 catalog, 2 pages, 3 regular font, 4 bold font, then (page, content) for each page.
  const objects = [];
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((items, i) => {
    const stream = items
      .map((l) => `BT /${l.bold ? "F2" : "F1"} ${l.size} Tf ${MARGIN} ${l.y.toFixed(2)} Td (${pdfText(l.text)}) Tj ET`)
      .join("\n");
    objects[pageIds[i]] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`;
    objects[pageIds[i] + 1] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, "latin1");
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}
