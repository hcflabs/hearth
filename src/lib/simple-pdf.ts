/**
 * Tiny browser-safe PDF writer for the static demo bundle.
 *
 * PDFKit is Node-only, so the browser-side demo export renders plain Helvetica
 * text pages with this minimal writer. It emits a valid PDF 1.4 file with an
 * xref table and supports nothing beyond fixed-width wrapped text lines.
 */

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 54;
const MARGIN_TOP = 60;
const LINE_HEIGHT = 14;
const FONT_SIZE = 11;
const MAX_CHARS_PER_LINE = 88;
const MAX_LINES_PER_PAGE = 48;

function toAscii(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\x20-\x7E\n]/g, "?");
}

function escapePdfString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapLine(line: string): string[] {
  if (line.length <= MAX_CHARS_PER_LINE) return [line];
  const wrapped: string[] = [];
  let current = "";
  for (const word of line.split(/\s+/)) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= MAX_CHARS_PER_LINE) {
      current += ` ${word}`;
    } else {
      wrapped.push(current);
      current = word;
    }
    while (current.length > MAX_CHARS_PER_LINE) {
      wrapped.push(current.slice(0, MAX_CHARS_PER_LINE));
      current = current.slice(MAX_CHARS_PER_LINE);
    }
  }
  if (current) wrapped.push(current);
  return wrapped.length > 0 ? wrapped : [""];
}

function paginate(lines: string[]): string[][] {
  const wrapped = lines.flatMap((line) =>
    line.split("\n").flatMap((part) => wrapLine(toAscii(part))),
  );
  const pages: string[][] = [];
  let current: string[] = [];
  for (const line of wrapped) {
    if (current.length >= MAX_LINES_PER_PAGE) {
      pages.push(current);
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) pages.push(current);
  return pages.length > 0 ? pages : [[""]];
}

function contentStream(lines: string[]): string {
  const textOps = lines
    .map((line) => `(${escapePdfString(line)}) Tj T*`)
    .join("\n");
  return `BT\n/F1 ${FONT_SIZE} Tf\n${MARGIN_X} ${PAGE_HEIGHT - MARGIN_TOP} Td\n${LINE_HEIGHT} TL\n${textOps}\nET`;
}

/** Renders wrapped plain text to a minimal one-font PDF as an ASCII string. */
export function renderSimplePdf(lines: string[]): string {
  const pages = paginate(lines);
  const objects: string[] = [];
  const pageObjectNumbers: number[] = [];
  const firstPageObject = 4;
  const catalog = `<< /Type /Catalog /Pages 2 0 R >>`;
  const font = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`;

  const pageObjects: string[] = [];
  const contentObjects: string[] = [];
  for (let index = 0; index < pages.length; index++) {
    const pageObjectNumber = firstPageObject + index * 2;
    const contentObjectNumber = pageObjectNumber + 1;
    pageObjectNumbers.push(pageObjectNumber);
    pageObjects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjectNumber} 0 R >>`,
    );
    const stream = contentStream(pages[index] ?? []);
    contentObjects.push(
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }

  const pagesObject = `<< /Type /Pages /Kids [${pageObjectNumbers
    .map((number) => `${number} 0 R`)
    .join(" ")}] /Count ${pageObjectNumbers.length} >>`;

  // object index = number - 1
  objects[0] = catalog;
  objects[1] = pagesObject;
  objects[2] = font;
  for (let index = 0; index < pageObjects.length; index++) {
    objects[firstPageObject - 1 + index * 2] = pageObjects[index]!;
    objects[firstPageObject + index * 2] = contentObjects[index]!;
  }

  let output = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let index = 0; index < objects.length; index++) {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = output.length;
  output += `xref\n0 ${objects.length + 1}\n`;
  output += `0000000000 65535 f \n`;
  for (const offset of offsets) {
    output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return output;
}
