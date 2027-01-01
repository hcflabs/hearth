import PDFDocument from "pdfkit";
import { bookletDesignFieldLabel, bookletRoomTypeLabel } from "@/lib/booklets";
import { metricAggregationLabel, metricKindLabel } from "@/lib/metrics";
import { formatPropertyAddress, propertyKindLabel } from "@/lib/properties";
import type { ShareBooklet, ShareBookletDesignField } from "@/server/validation/share-booklet";

/**
 * Print-safe PDF rendering for a validated, redacted share booklet.
 *
 * The renderer only ever reads the allowlisted fields on the already-redacted
 * `ShareBooklet` document produced by `buildShareBookletForExport`. It never
 * touches source rows, so the PDF inherits exactly the same redaction and
 * selection rules as the JSON export. Layout is fixed-margin A4 with wrapped
 * text, explicit page breaks, and a page footer on every page.
 */

const PAGE_SIZE = "A4" as const;
const PAGE_MARGIN = 56;
const FOOTER_SPACE = 24;
const MARGIN_TOP = PAGE_MARGIN;
const MARGIN_BOTTOM = PAGE_MARGIN + FOOTER_SPACE;
const FOOTER_Y_OFFSET = 26;

const COLORS = {
  ink: "#2F2A24",
  muted: "#6B5F55",
  clay: "#9C5233",
  sage: "#5F7054",
  rule: "#D9CEBE",
  panel: "#F6F1E8",
  white: "#FFFFFF",
} as const;

const CHANGE_STATUS_LABELS: Record<string, string> = {
  dreaming: "Dreaming",
  planned: "Planned",
  in_progress: "In progress",
  done: "Done",
};

/** Characters outside cp1252 that PDF's standard fonts can still encode. */
const CP1252_EXTRAS = new Set([
  "\u20AC",
  "\u201A",
  "\u0192",
  "\u201E",
  "\u2026",
  "\u2020",
  "\u2021",
  "\u02C6",
  "\u2030",
  "\u0160",
  "\u2039",
  "\u0152",
  "\u017D",
  "\u2018",
  "\u2019",
  "\u201C",
  "\u201D",
  "\u2022",
  "\u2013",
  "\u2014",
  "\u02DC",
  "\u2122",
  "\u0161",
  "\u203A",
  "\u0153",
  "\u017E",
  "\u0178",
  "\u00A0",
]);

/**
 * Keeps only characters the built-in PDF fonts can encode. Unsupported
 * characters (most emoji, CJK, math symbols) become "?" rather than breaking
 * PDF generation or producing blank glyphs in print.
 */
export function printablePdfText(value: string): string {
  const normalized = value.normalize("NFC");
  let out = "";
  for (const ch of normalized) {
    if (ch === "\n") {
      out += "\n";
      continue;
    }
    if (ch === "\r") continue;
    if (ch === "\t") {
      out += "  ";
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out += ch;
    } else if (CP1252_EXTRAS.has(ch)) {
      out += ch;
    } else {
      out += "?";
    }
  }
  return out;
}

type PdfDoc = InstanceType<typeof PDFDocument>;

function contentBottom(doc: PdfDoc): number {
  return doc.page.height - doc.page.margins.bottom;
}

function ensureSpace(doc: PdfDoc, needed: number): void {
  if (doc.y + needed > contentBottom(doc)) {
    doc.addPage();
  }
}

function contentWidth(doc: PdfDoc): number {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function formatMetricValue(
  kind: "measurement" | "currency" | "count" | "ratio",
  value: number,
  unit: string,
  locale: string,
): string {
  const safeUnit = printablePdfText(unit);
  try {
    if (kind === "currency" && /^[A-Za-z]{3}$/.test(unit)) {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: unit.toUpperCase(),
        maximumFractionDigits: 2,
      }).format(value);
    }
    const formatted = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 4,
    }).format(value);
    return `${formatted} ${safeUnit}`.trim();
  } catch {
    const formatted = Number.isFinite(value) ? String(value) : "0";
    return `${formatted} ${safeUnit}`.trim();
  }
}

function formatExportedDate(iso: string): string {
  return iso.slice(0, 10);
}

function sectionHeading(doc: PdfDoc, text: string): void {
  ensureSpace(doc, 44);
  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor(COLORS.clay)
    .text(printablePdfText(text), { width: contentWidth(doc) });
  doc.moveDown(0.35);
  const y = doc.y;
  doc
    .strokeColor(COLORS.rule)
    .lineWidth(0.75)
    .moveTo(PAGE_MARGIN, y)
    .lineTo(doc.page.width - PAGE_MARGIN, y)
    .stroke();
  doc.moveDown(0.7);
}

function subheading(doc: PdfDoc, text: string): void {
  ensureSpace(doc, 30);
  doc
    .font("Helvetica-Bold")
    .fontSize(12)
    .fillColor(COLORS.ink)
    .text(printablePdfText(text), { width: contentWidth(doc) });
  doc.moveDown(0.25);
}

function labelValue(doc: PdfDoc, label: string, value: string): void {
  const width = contentWidth(doc);
  const safeValue = printablePdfText(value);
  ensureSpace(doc, 30);
  doc
    .font("Helvetica-Bold")
    .fontSize(8.5)
    .fillColor(COLORS.muted)
    .text(printablePdfText(label).toUpperCase(), {
      width,
      characterSpacing: 0.8,
    });
  doc.moveDown(0.15);
  doc.font("Helvetica").fontSize(11).fillColor(COLORS.ink).text(safeValue, { width });
  doc.moveDown(0.55);
}

function paragraph(doc: PdfDoc, text: string, options?: { muted?: boolean }): void {
  const width = contentWidth(doc);
  const safeText = printablePdfText(text);
  doc.font("Helvetica").fontSize(10.5);
  const height = doc.heightOfString(safeText, { width, lineGap: 2 });
  const maxAvailable = contentBottom(doc) - doc.page.margins.top;
  ensureSpace(doc, Math.min(height, maxAvailable));
  doc
    .fillColor(options?.muted ? COLORS.muted : COLORS.ink)
    .text(safeText, { width, lineGap: 2 });
  doc.moveDown(0.55);
}

function divider(doc: PdfDoc): void {
  ensureSpace(doc, 16);
  const y = doc.y + 4;
  doc
    .strokeColor(COLORS.rule)
    .lineWidth(0.5)
    .moveTo(PAGE_MARGIN, y)
    .lineTo(doc.page.width - PAGE_MARGIN, y)
    .stroke();
  doc.y = y + 10;
}

function drawSwatch(doc: PdfDoc, hex: string): void {
  ensureSpace(doc, 24);
  const size = 12;
  const x = PAGE_MARGIN;
  const y = doc.y;
  doc.save();
  doc.rect(x, y, size, size).fill(hex);
  doc.lineWidth(0.6).strokeColor(COLORS.rule).rect(x, y, size, size).stroke();
  doc.restore();
  doc.x = x + size + 8;
  doc.y = y + 1;
  doc.font("Helvetica").fontSize(11).fillColor(COLORS.ink).text(printablePdfText(hex));
  doc.x = PAGE_MARGIN;
  doc.moveDown(0.6);
}

const DESIGN_FIELD_ORDER: ShareBookletDesignField[] = [
  "notes",
  "paintColor",
  "paintColorHex",
  "paintBrand",
  "paintFinish",
  "paintCode",
  "changes",
];

function renderRoomDesign(doc: PdfDoc, room: ShareBooklet["rooms"][number]): void {
  const design = room.design;
  if (!design) return;

  for (const field of DESIGN_FIELD_ORDER) {
    const value = design[field];
    if (value === undefined) continue;

    if (field === "paintColorHex") {
      if (value === null) continue;
      labelValue(doc, bookletDesignFieldLabel(field), String(value));
      drawSwatch(doc, String(value));
      continue;
    }

    if (field === "changes") {
      const changes = value;
      if (!Array.isArray(changes) || changes.length === 0) continue;
      ensureSpace(doc, 26);
      doc
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .fillColor(COLORS.muted)
        .text(printablePdfText(bookletDesignFieldLabel(field)).toUpperCase(), {
          width: contentWidth(doc),
          characterSpacing: 0.8,
        });
      doc.moveDown(0.3);
      for (const change of changes) {
        const status = CHANGE_STATUS_LABELS[change.status] ?? change.status;
        subheading(doc, `${change.title} · ${status}`);
        if (change.description) paragraph(doc, change.description, { muted: true });
      }
      doc.moveDown(0.3);
      continue;
    }

    if (value === null) continue;
    labelValue(doc, bookletDesignFieldLabel(field), String(value));
  }
}

function renderCover(doc: PdfDoc, booklet: ShareBooklet): void {
  const { manifest, exportMetadata } = booklet;
  const width = doc.page.width - PAGE_MARGIN * 2;
  const property = manifest.sourceProperty;

  doc.rect(0, 0, doc.page.width, 10).fill(COLORS.clay);

  doc
    .font("Helvetica-Bold")
    .fontSize(10)
    .fillColor(COLORS.sage)
    .text("HEARTH  ·  SHARE BOOKLET", PAGE_MARGIN, 112, {
      width,
      characterSpacing: 1.4,
    });

  const titleY = 142;
  const titleLength = Array.from(manifest.title).length;
  const titleSize = titleLength > 120 ? 22 : titleLength > 70 ? 27 : 32;
  doc.font("Times-Bold").fontSize(titleSize).fillColor(COLORS.ink);
  const fullTitleHeight = doc.heightOfString(printablePdfText(manifest.title), {
    width,
    lineGap: 3,
  });
  const titleHeight = Math.min(fullTitleHeight, 150);
  doc.text(printablePdfText(manifest.title), PAGE_MARGIN, titleY, {
    width,
    lineGap: 3,
    height: 150,
    ellipsis: true,
  });

  let y = titleY + titleHeight + 18;
  const propertyNameLength = Array.from(property.name).length;
  const propertyNameSize = propertyNameLength > 60 ? 12 : 14;
  doc
    .font("Helvetica-Bold")
    .fontSize(propertyNameSize)
    .fillColor(COLORS.clay)
    .text(printablePdfText(property.name), PAGE_MARGIN, y, {
      width,
      height: 40,
      ellipsis: true,
    });
  y = doc.y + 4;
  const address = formatPropertyAddress(property);
  if (address) {
    doc
      .font("Helvetica")
      .fontSize(11)
      .fillColor(COLORS.muted)
      .text(printablePdfText(address), PAGE_MARGIN, y, {
        width,
        height: 30,
        ellipsis: true,
      });
    y = doc.y;
  }

  y += 26;
  doc
    .moveTo(PAGE_MARGIN, y)
    .lineTo(PAGE_MARGIN + width, y)
    .strokeColor(COLORS.rule)
    .lineWidth(0.75)
    .stroke();

  const panelY = y + 26;
  const panelPadding = 18;
  const selection = manifest.selection;
  const selectionParts = [
    `${selection.roomCount} ${selection.roomCount === 1 ? "room" : "rooms"}`,
    `${selection.metricCount} ${selection.metricCount === 1 ? "metric" : "metrics"}`,
    selection.includeOwnerNotes ? "Owner notes included" : "No owner notes",
  ];
  const selectedFields = selection.roomDesignFields.map((field) => bookletDesignFieldLabel(field));

  const panelLines: { text: string; muted?: boolean }[] = [
    { text: "WHAT'S INSIDE", muted: false },
    { text: selectionParts.join("  ·  "), muted: false },
    ...(selectedFields.length > 0
      ? [{ text: `Room-design details: ${selectedFields.join(", ")}`, muted: true }]
      : [{ text: "No room-design details selected.", muted: true }]),
    {
      text: "Only the rooms, room-design details, metrics, and owner notes selected for this booklet are included. Private household records, account details, and unselected items are omitted.",
      muted: true,
    },
  ];

  doc.font("Helvetica-Bold").fontSize(9);
  let panelHeight = panelPadding * 2;
  for (const line of panelLines) {
    doc.font(line.muted ? "Helvetica" : "Helvetica-Bold").fontSize(line.muted ? 9.5 : 10);
    panelHeight += doc.heightOfString(printablePdfText(line.text), { width: width - panelPadding * 2, lineGap: 1.5 }) + 6;
  }

  doc.save();
  doc
    .roundedRect(PAGE_MARGIN, panelY, width, panelHeight, 8)
    .fillAndStroke(COLORS.panel, COLORS.rule);
  doc.restore();

  let lineY = panelY + panelPadding;
  for (const line of panelLines) {
    const isHeading = line === panelLines[0];
    doc
      .font(isHeading ? "Helvetica-Bold" : line.muted ? "Helvetica" : "Helvetica-Bold")
      .fontSize(isHeading ? 8.5 : line.muted ? 9.5 : 10)
      .fillColor(isHeading ? COLORS.sage : line.muted ? COLORS.muted : COLORS.ink);
    if (isHeading) {
      doc.text(printablePdfText(line.text), PAGE_MARGIN + panelPadding, lineY, {
        width: width - panelPadding * 2,
        characterSpacing: 0.9,
      });
    } else {
      doc.text(printablePdfText(line.text), PAGE_MARGIN + panelPadding, lineY, {
        width: width - panelPadding * 2,
        lineGap: 1.5,
      });
    }
    lineY = doc.y + 6;
  }

  const footerNote = `Exported ${formatExportedDate(exportMetadata.exportedAt)}  ·  Generated by ${exportMetadata.generator.name} ${exportMetadata.generator.version}  ·  Schema v${booklet.schemaVersion}  ·  Redaction policy v${manifest.redaction.policyVersion}`;
  doc
    .font("Helvetica")
    .fontSize(8.5)
    .fillColor(COLORS.muted)
    .text(printablePdfText(footerNote), PAGE_MARGIN, doc.page.height - 78, {
      width,
    });
}

function renderPropertySummary(doc: PdfDoc, booklet: ShareBooklet): void {
  const property = booklet.manifest.sourceProperty;
  sectionHeading(doc, "Property summary");
  labelValue(doc, "Property", property.name);
  labelValue(doc, "Type", propertyKindLabel(property.kind));
  const address = formatPropertyAddress(property);
  if (address) labelValue(doc, "Address", address);
  if (property.timezone) labelValue(doc, "Timezone", property.timezone);
  labelValue(doc, "Currency", property.currency);
}

function renderRooms(doc: PdfDoc, booklet: ShareBooklet): void {
  if (booklet.rooms.length === 0) return;
  sectionHeading(doc, "Selected rooms");
  for (const room of booklet.rooms) {
    ensureSpace(doc, 54);
    doc
      .font("Helvetica-Bold")
      .fontSize(13)
      .fillColor(COLORS.ink)
      .text(printablePdfText(room.name), { width: contentWidth(doc) });
    doc.moveDown(0.15);
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor(COLORS.muted)
      .text(printablePdfText(bookletRoomTypeLabel(room.roomType)), {
        width: contentWidth(doc),
      });
    doc.moveDown(0.5);
    renderRoomDesign(doc, room);
    divider(doc);
  }
}

function renderMetrics(doc: PdfDoc, booklet: ShareBooklet): void {
  if (booklet.metrics.length === 0) return;
  sectionHeading(doc, "Selected metrics");
  const locale = booklet.manifest.locale;
  for (const metric of booklet.metrics) {
    ensureSpace(doc, 70);
    doc
      .font("Helvetica-Bold")
      .fontSize(13)
      .fillColor(COLORS.ink)
      .text(printablePdfText(metric.name), { width: contentWidth(doc) });
    doc.moveDown(0.25);

    labelValue(doc, "Kind", metricKindLabel(metric.kind));
    labelValue(doc, "Unit", metric.unit);
    if (metric.category) labelValue(doc, "Category", metric.category);
    labelValue(doc, "Aggregation", metricAggregationLabel(metric.aggregation));
    if (metric.targetValue !== null) {
      labelValue(
        doc,
        "Target",
        formatMetricValue(metric.kind, metric.targetValue, metric.unit, locale),
      );
    }
    if (metric.description) labelValue(doc, "Description", metric.description);

    if (metric.readings.length > 0) {
      ensureSpace(doc, 34);
      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor(COLORS.sage)
        .text(
          printablePdfText(
            `Readings (${metric.readings.length})`,
          ).toUpperCase(),
          { width: contentWidth(doc), characterSpacing: 0.8 },
        );
      doc.moveDown(0.3);
      for (const reading of metric.readings) {
        const valueText = formatMetricValue(metric.kind, reading.value, metric.unit, locale);
        ensureSpace(doc, reading.notes ? 34 : 18);
        doc
          .font("Helvetica-Bold")
          .fontSize(10)
          .fillColor(COLORS.ink)
          .text(
            printablePdfText(`${reading.recordedOn}  ·  ${valueText}`),
            PAGE_MARGIN,
            doc.y,
            { width: contentWidth(doc) },
          );
        doc.moveDown(0.1);
        if (reading.notes) {
          paragraph(doc, reading.notes, { muted: true });
        }
      }
      doc.moveDown(0.3);
    } else {
      paragraph(doc, "No readings recorded for this metric.", { muted: true });
    }
    divider(doc);
  }
}

function renderOwnerNotes(doc: PdfDoc, booklet: ShareBooklet): void {
  const ownerNotes = booklet.ownerNotes;
  if (!ownerNotes) return;
  sectionHeading(doc, "Owner notes");
  paragraph(
    doc,
    "The notes below were written by the current owners for the next owners.",
    { muted: true },
  );
  if (ownerNotes.intro) paragraph(doc, ownerNotes.intro);
  for (const entry of ownerNotes.entries ?? []) {
    ensureSpace(doc, 40);
    subheading(doc, entry.title);
    paragraph(doc, entry.body);
  }
}

function drawFooters(doc: PdfDoc, booklet: ShareBooklet): void {
  const range = doc.bufferedPageRange();
  const total = range.count;
  const title = printablePdfText(booklet.manifest.title);

  for (let i = 0; i < total; i++) {
    doc.switchToPage(range.start + i);
    // Each buffered page carries its own margins; clearing the bottom margin
    // keeps footer text at the bottom edge from accidentally spawning a page.
    doc.page.margins.bottom = 0;
    const footerY = doc.page.height - FOOTER_Y_OFFSET;
    doc
      .strokeColor(COLORS.rule)
      .lineWidth(0.5)
      .moveTo(PAGE_MARGIN, footerY - 8)
      .lineTo(doc.page.width - PAGE_MARGIN, footerY - 8)
      .stroke();
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(title, PAGE_MARGIN, footerY, {
        width: contentWidth(doc) - 90,
        height: 10,
        lineBreak: false,
        ellipsis: true,
      });
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(`Page ${i + 1} of ${total}`, PAGE_MARGIN, footerY, {
        width: contentWidth(doc),
        align: "right",
        lineBreak: false,
      });
  }
}

/** Renders a validated share booklet to a print-safe A4 PDF. */
export function renderShareBookletPdf(booklet: ShareBooklet): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: PAGE_SIZE,
      margins: {
        top: MARGIN_TOP,
        bottom: MARGIN_BOTTOM,
        left: PAGE_MARGIN,
        right: PAGE_MARGIN,
      },
      bufferPages: true,
      info: {
        Title: printablePdfText(booklet.manifest.title),
        Subject: "Hearth share booklet",
        Author: "Hearth",
        Creator: "Hearth",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    renderCover(doc, booklet);
    doc.addPage();

    renderPropertySummary(doc, booklet);
    renderRooms(doc, booklet);
    renderMetrics(doc, booklet);
    renderOwnerNotes(doc, booklet);

    drawFooters(doc, booklet);
    doc.end();
  });
}
