// Builds a styled, paginated PDF listing a club's important events without an external library.

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 42;
const CONTENT_TOP = 658;
const CONTENT_BOTTOM = 54;
const LINE_HEIGHT = 15;
const BASE_COLORS = {
  navy: [24, 42, 69],
  ink: [38, 51, 68],
  muted: [105, 119, 137],
  border: [223, 230, 237],
  card: [249, 251, 253],
  white: [255, 255, 255]
};

function mixColors(foreground, background, opacity) {
  return foreground.map((channel, index) => Math.round(channel * opacity + background[index] * (1 - opacity)));
}

function createColors(primaryColor) {
  const hex = /^#([\da-f]{6})$/i.exec(primaryColor || '#6744c2')?.[1];
  const primary = hex
    ? [0, 2, 4].map((index) => Number.parseInt(hex.slice(index, index + 2), 16))
    : [103, 68, 194];
  const navy = mixColors(primary, BASE_COLORS.navy, 0.34);
  return {
    ...BASE_COLORS,
    navy,
    primary,
    accentText: mixColors(primary, BASE_COLORS.navy, 0.62),
    badge: mixColors(primary, navy, 0.24),
    border: mixColors(primary, BASE_COLORS.border, 0.18),
    card: mixColors(primary, BASE_COLORS.card, 0.025)
  };
}

function pdfText(value) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrap(text, size, width) {
  const maxChars = Math.max(10, Math.floor(width / (size * 0.5)));
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (word.length > maxChars) {
      if (line) { lines.push(line); line = ""; }
      for (let i = 0; i < word.length; i += maxChars) lines.push(word.slice(i, i + maxChars));
    } else if (!line) line = word;
    else if ((line + " " + word).length <= maxChars) line += " " + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function color(values, operator) {
  return `${values.map((value) => (value / 255).toFixed(3)).join(" ")} ${operator}`;
}

function rectangle(x, y, width, height, fill, stroke) {
  const drawFill = `${color(fill, "rg")} ${x} ${y} ${width} ${height} re f`;
  if (!stroke) return `q ${drawFill} Q`;
  return `q ${drawFill} ${color(stroke, "RG")} 0.7 w ${x} ${y} ${width} ${height} re S Q`;
}

function drawText(x, y, size, text, { bold = false, fill = BASE_COLORS.ink } = {}) {
  return `BT /${bold ? "F2" : "F1"} ${size} Tf ${color(fill, "rg")} ${x} ${y} Td (${pdfText(text)}) Tj ET`;
}

export function formatEventDate(date) {
  const d = new Date(date);
  return d.toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
  });
}

function formatEventTime(time) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || "");
  if (!match) return "";
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? "PM" : "AM"}`;
}

function startPage(clubName, termName, eventCount, colors) {
  const commands = [
    rectangle(0, 682, PAGE_W, 160, colors.navy),
    rectangle(0, 837, PAGE_W, 5, colors.primary),
    drawText(MARGIN, 792, 9, "IMPORTANT EVENTS", { bold: true, fill: colors.white })
  ];
  const clubLines = wrap(clubName, 20, 365).slice(0, 2);
  if (clubLines.length === 2 && wrap(clubName, 20, 365).length > 2) {
    clubLines[1] = `${clubLines[1].slice(0, 34)}...`;
  }
  clubLines.forEach((line, index) => {
    commands.push(drawText(MARGIN, 758 - index * 24, 20, line, { bold: true, fill: colors.white }));
  });
  if (termName) commands.push(drawText(MARGIN, 706, 10, termName, { fill: [202, 215, 228] }));
  commands.push(
    rectangle(462, 727, 91, 52, colors.badge),
    drawText(475, 754, 17, String(eventCount), { bold: true, fill: colors.white }),
    drawText(475, 739, 8, eventCount === 1 ? "EVENT" : "EVENTS", { bold: true, fill: [202, 215, 228] })
  );
  return commands;
}

function addFooter(commands, pageNumber, pageCount, colors) {
  commands.push(
    `q ${color(colors.border, "RG")} 0.7 w ${MARGIN} 39 m ${PAGE_W - MARGIN} 39 l S Q`,
    drawText(MARGIN, 23, 8, "CLUB EVENTS", { bold: true, fill: colors.muted }),
    drawText(PAGE_W - MARGIN - 45, 23, 8, `PAGE ${pageNumber} OF ${pageCount}`, { fill: colors.muted })
  );
}

function addCard(commands, top, date, lines, continuation, colors) {
  const height = 52 + Math.max(0, lines.length - 1) * LINE_HEIGHT;
  const bottom = top - height;
  commands.push(
    rectangle(MARGIN, bottom, PAGE_W - MARGIN * 2, height, colors.card, colors.border),
    rectangle(MARGIN, bottom, 4, height, colors.primary),
    drawText(MARGIN + 18, top - 20, 9, continuation ? `${date}  -  CONTINUED` : date, {
      bold: true, fill: colors.accentText
    })
  );
  lines.forEach((line, index) => {
    commands.push(drawText(MARGIN + 18, top - 40 - index * LINE_HEIGHT, 12, line, {
      bold: index === 0, fill: colors.ink
    }));
  });
  return bottom - 12;
}

// events: [{ name, date }]
export function buildClubEventsPdf({ clubName, termName, events = [], primaryColor }) {
  const colors = createColors(primaryColor);
  const sorted = [...events].sort((a, b) => new Date(a.date) - new Date(b.date));
  const pages = [startPage(clubName, termName, sorted.length, colors)];
  let y = CONTENT_TOP;
  const maxLines = Math.floor((CONTENT_TOP - CONTENT_BOTTOM - 64) / LINE_HEIGHT) + 1;

  if (!sorted.length) {
    pages[0].push(
      rectangle(MARGIN, y - 70, PAGE_W - MARGIN * 2, 70, colors.card, colors.border),
      rectangle(MARGIN, y - 70, 4, 70, colors.primary),
      drawText(MARGIN + 20, y - 42, 12, "No events have been added yet.", { fill: colors.muted })
    );
  }

  for (const event of sorted) {
    const titleLines = wrap(event.name, 12, PAGE_W - MARGIN * 2 - 36);
    for (let offset = 0; offset < titleLines.length; offset += maxLines) {
      const chunk = titleLines.slice(offset, offset + maxLines);
      const cardHeight = 52 + Math.max(0, chunk.length - 1) * LINE_HEIGHT;
      if (y - cardHeight < CONTENT_BOTTOM) {
        pages.push(startPage(clubName, termName, sorted.length, colors));
        y = CONTENT_TOP;
      }
      const timeRange = event.startTime && event.endTime
        ? ` | ${formatEventTime(event.startTime)} to ${formatEventTime(event.endTime)}`
        : "";
      y = addCard(pages[pages.length - 1], y, `${formatEventDate(event.date)}${timeRange}`, chunk, offset > 0, colors);
    }
  }

  pages.forEach((commands, index) => addFooter(commands, index + 1, pages.length, colors));

  // Objects: 1 catalog, 2 pages, 3 regular font, 4 bold font, then (page, content) for each page.
  const objects = [];
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((commands, index) => {
    const pageId = pageIds[index];
    const stream = commands.join("\n");
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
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
