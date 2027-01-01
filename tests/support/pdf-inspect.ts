import { inflateSync } from "node:zlib";

/**
 * Minimal PDF inspector for tests: extracts page count, MediaBox sizes, and
 * decoded text from PDFKit's Flate-compressed content streams. It is not a
 * general PDF parser — it only understands the shapes PDFKit emits.
 */

interface PdfObject {
  number: number;
  body: string;
}

function parseObjects(source: string): Map<number, PdfObject> {
  const objects = new Map<number, PdfObject>();
  const re = /(\d+) 0 obj\b([\s\S]*?)endobj/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const number = Number(match[1]);
    objects.set(number, { number, body: match[2] ?? "" });
  }
  return objects;
}

function inflateObjectStream(body: string): string | null {
  const streamIndex = body.indexOf("stream");
  if (streamIndex < 0) return null;
  const dict = body.slice(0, streamIndex);
  const filterMatch = dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/);
  const lengthMatch = dict.match(/\/Length\s+(\d+)/);
  if (!lengthMatch) return null;
  let start = streamIndex + "stream".length;
  if (body[start] === "\r") start += 1;
  if (body[start] === "\n") start += 1;
  const length = Number(lengthMatch[1]);
  const raw = Buffer.from(body.slice(start, start + length), "latin1");
  if (!filterMatch || !filterMatch[1]?.includes("FlateDecode")) {
    // Uncompressed content streams (minimal writers) are read as-is.
    return raw.toString("latin1");
  }
  try {
    return inflateSync(raw).toString("latin1");
  } catch {
    return null;
  }
}

const CP1252_HIGH = [
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6,
  0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f, 0x0090, 0x2018,
  0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161,
  0x203a, 0x0153, 0x009d, 0x017e, 0x0178,
];

/**
 * Decode WinAnsi (cp1252) bytes explicitly instead of relying on
 * `TextDecoder("windows-1252")`, whose mapping of 0x80-0x9F depends on the
 * runtime's ICU build.
 */
function decodeWinAnsi(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    if (byte >= 0x80 && byte <= 0x9f) {
      out += String.fromCodePoint(CP1252_HIGH[byte - 0x80] ?? byte);
    } else {
      out += String.fromCharCode(byte);
    }
  }
  return out;
}

function decodeLiteral(raw: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") {
      bytes.push(ch.charCodeAt(0) & 0xff);
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;
    if (next === "n") {
      bytes.push(0x0a);
      i++;
    } else if (next === "r") {
      bytes.push(0x0d);
      i++;
    } else if (next === "t") {
      bytes.push(0x09);
      i++;
    } else if (next === "b") {
      bytes.push(0x08);
      i++;
    } else if (next === "f") {
      bytes.push(0x0c);
      i++;
    } else if (next === "(" || next === ")" || next === "\\") {
      bytes.push(next.charCodeAt(0));
      i++;
    } else if (/[0-7]/.test(next)) {
      let octal = "";
      let j = i + 1;
      while (octal.length < 3 && /[0-7]/.test(raw[j] ?? "")) {
        octal += raw[j];
        j++;
      }
      bytes.push(parseInt(octal, 8) & 0xff);
      i = j - 1;
    } else if (next === "\n") {
      i++;
    } else {
      bytes.push(next.charCodeAt(0));
      i++;
    }
  }
  return decodeWinAnsi(Uint8Array.from(bytes));
}

function decodeHex(hex: string): string {
  const cleaned = hex.replace(/\s+/g, "");
  const normalized = cleaned.length % 2 === 0 ? cleaned : `${cleaned}0`;
  return decodeWinAnsi(Uint8Array.from(Buffer.from(normalized, "hex")));
}

function decodeTextTokens(fragment: string): string {
  let out = "";
  const tokenRe =
    /<([0-9A-Fa-f\s]*)>|\((?:\\.|[^\\()])*\)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(fragment)) !== null) {
    if (match[1] !== undefined) {
      out += decodeHex(match[1]);
    } else if (match[0].startsWith("(")) {
      out += decodeLiteral(match[0].slice(1, -1));
    }
  }
  return out;
}

function extractTextFromContent(content: string): string {
  const lines: string[] = [];
  const blocks = content.match(/BT[\s\S]*?ET/g) ?? [];
  for (const block of blocks) {
    const tjRe = /\[([\s\S]*?)\]\s*TJ|(<[^>]*>|\((?:\\[\s\S]|[^\\()])*\))\s*Tj/g;
    let match: RegExpExecArray | null;
    while ((match = tjRe.exec(block)) !== null) {
      const fragment = match[1] !== undefined ? `[${match[1]}]` : (match[2] ?? "");
      lines.push(decodeTextTokens(fragment));
    }
  }
  return lines.join("\n");
}

export interface PdfInspection {
  pageCount: number;
  pageSizes: { width: number; height: number }[];
  pageTexts: string[];
  text: string;
}

export function inspectPdf(buffer: Buffer): PdfInspection {
  const source = buffer.toString("latin1");
  const objects = parseObjects(source);
  const pageNumbers: number[] = [];
  const pageSizes: { width: number; height: number }[] = [];
  const contentByPage: string[] = [];

  for (const [number, object] of objects) {
    if (!/\/Type\s*\/Page\b(?!s)/.test(object.body)) continue;
    pageNumbers.push(number);
    const box = object.body.match(
      /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/,
    );
    if (box) {
      pageSizes.push({
        width: Number(box[3]) - Number(box[1]),
        height: Number(box[4]) - Number(box[2]),
      });
    }
    const contents = object.body.match(/\/Contents\s+(\d+)\s+0\s+R/);
    if (!contents) {
      contentByPage.push("");
      continue;
    }
    const streamObject = objects.get(Number(contents[1]));
    const inflated = streamObject ? inflateObjectStream(streamObject.body) : null;
    contentByPage.push(inflated ? extractTextFromContent(inflated) : "");
  }

  return {
    pageCount: pageNumbers.length,
    pageSizes,
    pageTexts: contentByPage,
    text: contentByPage.join("\n\n"),
  };
}

export function normalizePdfWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
