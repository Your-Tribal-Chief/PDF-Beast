import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A fixture PDF whose page i (1-based) contains the text "Page i". */
export async function makePdf(pages: number, opts: { rotate?: number[]; size?: [number, number]; title?: string } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage(opts.size ?? [595.28, 841.89]);
    p.drawText(`Page ${i}`, { x: 36, y: p.getHeight() - 60, size: 24, font });
    if (opts.rotate?.[i - 1]) p.setRotation(degrees(opts.rotate[i - 1]));
  }
  if (opts.title) doc.setTitle(opts.title);
  return doc.save();
}

/** Text of each page, via pdf.js (an independent parser from pdf-lib). */
export async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: false }).promise;
  const out: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const tc = await (await pdf.getPage(i)).getTextContent();
    out.push(tc.items.map((it: any) => it.str ?? "").join(" ").replace(/\s+/g, " ").trim());
  }
  await pdf.destroy();
  return out;
}

let qpdfAvailable: boolean | null = null;
/** Structural validation with qpdf when it is installed (CI installs it). */
export function qpdfCheck(bytes: Uint8Array) {
  if (qpdfAvailable === null) {
    try { execFileSync("qpdf", ["--version"], { stdio: "ignore" }); qpdfAvailable = true; } catch { qpdfAvailable = false; }
  }
  if (!qpdfAvailable) return;
  const dir = mkdtempSync(join(tmpdir(), "pdfbeast-"));
  const f = join(dir, "check.pdf");
  writeFileSync(f, bytes);
  execFileSync("qpdf", ["--check", f], { stdio: "pipe" }); // throws on errors (exit 2)
}
