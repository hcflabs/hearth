import PDFDocument from "pdfkit";
import { printablePdfText } from "@/lib/booklets-pdf";
import {
  sittingInstructionsDate,
  sittingInstructionsPetLine,
  type SittingInstructionsPrintableDocument,
  type SittingInstructionsPrintableEntry,
} from "@/lib/sitting-instructions-document";

/**
 * Print-safe PDF rendering for the household sitting instructions.
 *
 * Reads only the redacted, human-readable document produced by
 * `buildSittingInstructionsDocument` — never request-scoped rows — so no
 * internal identifiers or edit metadata can reach the page. Layout is A4 with
 * fixed margins, a summary page (title, generation date, covered pets, and any
 * emergency contacts), and one section per instruction kind starting on its
 * own page. Paragraphs are placed atomically so page breaks fall between
 * instructions instead of splitting them mid-paragraph.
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
  rule: "#D9CEBE",
} as const;

type PdfDoc = InstanceType<typeof PDFDocument>;

function contentBottom(doc: PdfDoc): number {
  return doc.page.height - doc.page.margins.bottom;
}

function contentWidth(doc: PdfDoc): number {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function ensureSpace(doc: PdfDoc, needed: number): void {
  if (doc.y + needed > contentBottom(doc)) {
    doc.addPage();
  }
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

function labelValue(doc: PdfDoc, label: string, value: string): void {
  const width = contentWidth(doc);
  const safeValue = printablePdfText(value);
  doc.font("Helvetica-Bold").fontSize(8.5);
  const labelHeight = doc.heightOfString(printablePdfText(label).toUpperCase(), {
    width,
    characterSpacing: 0.8,
  });
  doc.font("Helvetica").fontSize(11);
  const valueHeight = doc.heightOfString(safeValue, { width });
  ensureSpace(doc, labelHeight + valueHeight + 18);
  doc
    .font("Helvetica-Bold")
    .fontSize(8.5)
    .fillColor(COLORS.muted)
    .text(printablePdfText(label).toUpperCase(), { width, characterSpacing: 0.8 });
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

/** Keeps an instruction title and its paragraph together on one page. */
function instructionEntry(doc: PdfDoc, entry: SittingInstructionsPrintableEntry): void {
  const width = contentWidth(doc);
  const safeTitle = printablePdfText(entry.title);
  const safeContent = printablePdfText(entry.content);

  doc.font("Helvetica-Bold").fontSize(12);
  const titleHeight = doc.heightOfString(safeTitle, { width });
  doc.font("Helvetica").fontSize(10.5);
  const contentHeight = doc.heightOfString(safeContent, { width, lineGap: 2 });

  const maxAvailable = contentBottom(doc) - doc.page.margins.top;
  const needed = Math.min(titleHeight + 6 + contentHeight, maxAvailable);
  ensureSpace(doc, needed);

  doc
    .font("Helvetica-Bold")
    .fontSize(12)
    .fillColor(COLORS.ink)
    .text(safeTitle, { width });
  doc.moveDown(0.25);
  doc
    .font("Helvetica")
    .fontSize(10.5)
    .fillColor(COLORS.ink)
    .text(safeContent, { width, lineGap: 2 });
  doc.moveDown(0.85);
}

function renderSummary(doc: PdfDoc, document: SittingInstructionsPrintableDocument): void {
  const width = contentWidth(doc);
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .fillColor(COLORS.clay)
    .text("HEARTH", { width, characterSpacing: 2 });
  doc.moveDown(0.6);
  doc
    .font("Helvetica-Bold")
    .fontSize(24)
    .fillColor(COLORS.ink)
    .text(printablePdfText(document.title), { width });
  doc.moveDown(0.4);
  doc
    .font("Helvetica")
    .fontSize(10.5)
    .fillColor(COLORS.muted)
    .text(printablePdfText(`Generated on ${sittingInstructionsDate(document.generatedAt)}`), {
      width,
    });
  doc.moveDown(1.2);

  sectionHeading(doc, "Pets these instructions cover");
  if (document.pets.length === 0) {
    paragraph(doc, "No pets are covered by these instructions.", { muted: true });
  } else {
    for (const pet of document.pets) {
      paragraph(doc, sittingInstructionsPetLine(pet));
    }
  }

  if (document.contacts.length > 0 || document.emergencyVets.length > 0) {
    sectionHeading(doc, "Emergency contacts");
    for (const contact of document.contacts) {
      labelValue(doc, contact.label, contact.value);
    }
    for (const vet of document.emergencyVets) {
      const vetParts = [vet.clinicName, vet.phone, vet.address, vet.hours].filter(Boolean);
      labelValue(doc, "Emergency vet", vetParts.join("\n"));
    }
  }
}

function renderSection(
  doc: PdfDoc,
  heading: string,
  entries: SittingInstructionsPrintableEntry[],
): void {
  if (entries.length === 0) return;
  doc.addPage();
  sectionHeading(doc, heading);
  for (const entry of entries) {
    instructionEntry(doc, entry);
  }
}

function drawFooters(doc: PdfDoc, title: string): void {
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let i = 0; i < total; i++) {
    doc.switchToPage(range.start + i);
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
      .text(printablePdfText(title), PAGE_MARGIN, footerY, {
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

/** Renders the printable sitting-instructions document to a print-safe A4 PDF. */
export function renderSittingInstructionsPdf(
  document: SittingInstructionsPrintableDocument,
): Promise<Buffer> {
  if (document.houseSitting.length === 0 && document.petSitting.length === 0) {
    return Promise.reject(new Error("No sitting instructions to render."));
  }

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
        Title: printablePdfText(document.title),
        Subject: "Hearth sitting instructions",
        Author: "Hearth",
        Creator: "Hearth",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    renderSummary(doc, document);
    renderSection(doc, "House-sitting instructions", document.houseSitting);
    renderSection(doc, "Pet-sitting instructions", document.petSitting);

    drawFooters(doc, document.title);
    doc.end();
  });
}
