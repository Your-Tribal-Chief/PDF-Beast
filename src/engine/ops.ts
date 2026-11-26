/**
 * PDF Beast page-operation engine.
 *
 * Pure functions: bytes in, bytes out. They run inside a Web Worker in the app
 * (so the UI never blocks) and directly in Node for the automated tests.
 * Nothing here touches the network or the file system.
 */
import {
  PDFDocument,
  PDFName,
  PDFPage,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
} from "pdf-lib";
import { chunkPages, describeGroup, parsePageSet, parseRangeGroups, parseRanges } from "../lib/pages";

export type Bytes = Uint8Array;
export interface OutFile {
  name: string;
  bytes: Bytes;
}

export class UserError extends Error {}

const PRODUCER = "PDF Beast";

// ---------------------------------------------------------------------------
// Loading and saving
// ---------------------------------------------------------------------------

export async function load(bytes: Bytes, label = "This file"): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/encrypt/i.test(msg)) {
      throw new UserError(`${label} is password-protected. Unlock it first, then try again.`);
    }
    if (/No PDF header|Failed to parse|invalid|Expected/i.test(msg)) {
      throw new UserError(`${label} is not a valid PDF or is damaged (${msg}).`);
    }
    throw new UserError(`${label} could not be opened: ${msg}`);
  }
}

export async function save(doc: PDFDocument): Promise<Bytes> {
  doc.setProducer(PRODUCER);
  doc.setModificationDate(new Date());
  return doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
}

function copyInfo(from: PDFDocument, to: PDFDocument) {
  const title = from.getTitle();
  const author = from.getAuthor();
  const subject = from.getSubject();
  const keywords = from.getKeywords();
  const creator = from.getCreator();
  if (title) to.setTitle(title);
  if (author) to.setAuthor(author);
  if (subject) to.setSubject(subject);
  if (keywords) to.setKeywords(keywords.split(/\s*[,;]\s*|\s+/).filter(Boolean));
  if (creator) to.setCreator(creator);
  const created = from.getCreationDate();
  if (created) to.setCreationDate(created);
}

/** Build a new document from source page indices (may reorder or repeat). */
async function rebuild(src: PDFDocument, indices: number[]): Promise<PDFDocument> {
  const out = await PDFDocument.create({ updateMetadata: false });
  copyInfo(src, out);
  const pages = await out.copyPages(src, indices);
  for (const p of pages) out.addPage(p);
  return out;
}

function stem(name: string): string {
  return name.replace(/\.[^./\\]+$/, "");
}

// ---------------------------------------------------------------------------
// Organize
// ---------------------------------------------------------------------------

export async function merge(files: { name: string; bytes: Bytes }[]): Promise<Bytes> {
  if (files.length < 2) throw new UserError("Add at least two PDFs to merge.");
  const out = await PDFDocument.create({ updateMetadata: false });
  for (const f of files) {
    const src = await load(f.bytes, f.name);
    const pages = await out.copyPages(src, src.getPageIndices());
    for (const p of pages) out.addPage(p);
  }
  out.setTitle(stem(files[0].name));
  return save(out);
}

export type SplitMode = { kind: "ranges"; ranges: string } | { kind: "every"; every: number } | { kind: "all" };

export async function split(bytes: Bytes, name: string, mode: SplitMode): Promise<OutFile[]> {
  const src = await load(bytes, name);
  const n = src.getPageCount();
  let groups: number[][];
  if (mode.kind === "ranges") groups = parseRangeGroups(mode.ranges, n);
  else if (mode.kind === "every") groups = chunkPages(n, mode.every);
  else groups = chunkPages(n, 1);
  const base = stem(name);
  const outs: OutFile[] = [];
  for (const g of groups) {
    const doc = await rebuild(src, g);
    outs.push({ name: `${base}_pages_${describeGroup(g)}.pdf`, bytes: await save(doc) });
  }
  return outs;
}

export async function extractPages(bytes: Bytes, name: string, ranges: string): Promise<Bytes> {
  const src = await load(bytes, name);
  return save(await rebuild(src, parseRanges(ranges, src.getPageCount())));
}

export async function removePages(bytes: Bytes, name: string, ranges: string): Promise<Bytes> {
  const src = await load(bytes, name);
  const n = src.getPageCount();
  const drop = parsePageSet(ranges, n);
  const keep = src.getPageIndices().filter((i) => !drop.has(i));
  if (keep.length === 0) throw new UserError("You can't remove every page. Keep at least one.");
  return save(await rebuild(src, keep));
}

export async function reorderPages(bytes: Bytes, name: string, order: string): Promise<Bytes> {
  const src = await load(bytes, name);
  const n = src.getPageCount();
  const idx = parseRanges(order, n);
  const seen = new Set(idx);
  if (seen.size !== n || idx.length !== n) {
    const missing = src.getPageIndices().filter((i) => !seen.has(i)).map((i) => i + 1);
    throw new UserError(
      missing.length
        ? `The new order must list every page exactly once. Missing: ${missing.slice(0, 12).join(", ")}${missing.length > 12 ? "…" : ""}.`
        : "The new order must list every page exactly once. Some pages appear twice.",
    );
  }
  return save(await rebuild(src, idx));
}

export async function reversePages(bytes: Bytes, name: string): Promise<Bytes> {
  const src = await load(bytes, name);
  return save(await rebuild(src, src.getPageIndices().reverse()));
}

export async function duplicatePages(bytes: Bytes, name: string, ranges: string, copies: number): Promise<Bytes> {
  const src = await load(bytes, name);
  const dup = parsePageSet(ranges, src.getPageCount());
  if (!Number.isInteger(copies) || copies < 1 || copies > 50) throw new UserError("Copies must be between 1 and 50.");
  const order: number[] = [];
  for (const i of src.getPageIndices()) {
    order.push(i);
    if (dup.has(i)) for (let k = 0; k < copies; k++) order.push(i);
  }
  return save(await rebuild(src, order));
}

export async function rotatePages(bytes: Bytes, name: string, angle: 90 | 180 | 270, ranges: string): Promise<Bytes> {
  const doc = await load(bytes, name);
  const pages = doc.getPages();
  const set = ranges.trim() ? parsePageSet(ranges, pages.length) : new Set(pages.map((_, i) => i));
  pages.forEach((p, i) => {
    if (!set.has(i)) return;
    p.setRotation(degrees((((p.getRotation().angle + angle) % 360) + 360) % 360));
  });
  return save(doc);
}

export async function addBlankPages(bytes: Bytes, name: string, after: string, count: number): Promise<Bytes> {
  const doc = await load(bytes, name);
  const n = doc.getPageCount();
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new UserError("Blank pages per position must be between 1 and 100.");
  const positions = after.trim() ? [...parsePageSet(after, n)].sort((a, b) => b - a) : [n - 1];
  for (const pos of positions) {
    const ref = doc.getPage(pos);
    const { width, height } = ref.getSize();
    for (let k = 0; k < count; k++) {
      const blank = doc.insertPage(pos + 1, [width, height]);
      blank.setRotation(ref.getRotation());
    }
  }
  return save(doc);
}

export async function insertPdf(
  bytes: Bytes,
  name: string,
  other: Bytes,
  otherName: string,
  afterPage: number,
): Promise<Bytes> {
  const doc = await load(bytes, name);
  const src = await load(other, otherName);
  const n = doc.getPageCount();
  if (!Number.isInteger(afterPage) || afterPage < 0 || afterPage > n) {
    throw new UserError(`Insert position must be between 0 (before the first page) and ${n}.`);
  }
  const pages = await doc.copyPages(src, src.getPageIndices());
  pages.forEach((p, k) => doc.insertPage(afterPage + k, p));
  return save(doc);
}

// ---------------------------------------------------------------------------
// Geometry helpers: work in "visual" coordinates (what the reader sees, after
// page rotation and crop) and map to the page's user space.
// ---------------------------------------------------------------------------

interface Visual {
  width: number;
  height: number;
  rotation: number;
  box: { x: number; y: number; width: number; height: number };
}

function visualOf(page: PDFPage): Visual {
  const box = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const swap = rotation === 90 || rotation === 270;
  return { width: swap ? box.height : box.width, height: swap ? box.width : box.height, rotation, box };
}

/** Map a visual point to user space; returns the extra rotation text needs to look upright. */
export function toUser(v: Visual, vx: number, vy: number): { x: number; y: number; rotate: number } {
  const { x: x0, y: y0, width: w, height: h } = v.box;
  switch (v.rotation) {
    case 90:
      return { x: x0 + w - vy, y: y0 + vx, rotate: 90 };
    case 180:
      return { x: x0 + w - vx, y: y0 + h - vy, rotate: 180 };
    case 270:
      return { x: x0 + vy, y: y0 + h - vx, rotate: 270 };
    default:
      return { x: x0 + vx, y: y0 + vy, rotate: 0 };
  }
}

function checkEncodable(font: PDFFont, text: string) {
  try {
    font.encodeText(text);
  } catch {
    throw new UserError(
      "This text uses characters the built-in fonts can't draw (for example Bengali). Use Latin letters, digits and common symbols for now.",
    );
  }
}

function hexToRgb(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return rgb(0, 0, 0);
  const v = parseInt(m[1], 16);
  return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

export type Position =
  | "bottom-center"
  | "bottom-left"
  | "bottom-right"
  | "top-center"
  | "top-left"
  | "top-right";

/** Draw a line of text at a visual anchor. */
function drawAnchored(
  page: PDFPage,
  font: PDFFont,
  text: string,
  size: number,
  position: Position,
  margin: number,
  color: ReturnType<typeof rgb>,
) {
  const v = visualOf(page);
  const width = font.widthOfTextAtSize(text, size);
  const [vert, horiz] = position.split("-") as ["top" | "bottom", "left" | "center" | "right"];
  const vx = horiz === "left" ? margin : horiz === "right" ? v.width - margin - width : (v.width - width) / 2;
  const vy = vert === "bottom" ? margin : v.height - margin - font.heightAtSize(size, { descender: false });
  const u = toUser(v, vx, vy);
  page.drawText(text, { x: u.x, y: u.y, size, font, color, rotate: degrees(u.rotate) });
}

function fillTemplate(template: string, n: number, total: number): string {
  const date = new Date().toISOString().slice(0, 10);
  return template.replace(/\{page\}/g, String(n)).replace(/\{total\}/g, String(total)).replace(/\{date\}/g, date);
}

export interface StampOptions {
  text: string; // template with {page} {total} {date}
  position: Position;
  size: number;
  margin: number;
  color: string;
  startAt: number;
  ranges: string; // empty = all
}

export async function stampText(bytes: Bytes, name: string, o: StampOptions): Promise<Bytes> {
  const doc = await load(bytes, name);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const set = o.ranges.trim() ? parsePageSet(o.ranges, pages.length) : null;
  if (!o.text.trim()) throw new UserError("Enter the text to add.");
  if (!(o.size > 0 && o.size <= 200)) throw new UserError("Font size must be between 1 and 200.");
  checkEncodable(font, fillTemplate(o.text, 1, pages.length));
  const color = hexToRgb(o.color);
  const total = set ? set.size : pages.length;
  let counter = o.startAt;
  pages.forEach((page, i) => {
    if (set && !set.has(i)) return;
    drawAnchored(page, font, fillTemplate(o.text, counter, total + o.startAt - 1), o.size, o.position, o.margin, color);
    counter++;
  });
  return save(doc);
}

export interface WatermarkOptions {
  text: string;
  size: number;
  opacity: number; // 0..1
  angle: number; // degrees, counter-clockwise as seen by the reader
  color: string;
  ranges: string;
}

export async function watermark(bytes: Bytes, name: string, o: WatermarkOptions): Promise<Bytes> {
  const doc = await load(bytes, name);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  if (!o.text.trim()) throw new UserError("Enter the watermark text.");
  checkEncodable(font, o.text);
  const pages = doc.getPages();
  const set = o.ranges.trim() ? parsePageSet(o.ranges, pages.length) : null;
  const color = hexToRgb(o.color);
  const opacity = Math.min(1, Math.max(0.02, o.opacity));
  pages.forEach((page, i) => {
    if (set && !set.has(i)) return;
    const v = visualOf(page);
    const size = o.size > 0 ? o.size : Math.min(v.width, v.height) / 8;
    const width = font.widthOfTextAtSize(o.text, size);
    const height = font.heightAtSize(size, { descender: false });
    const a = (o.angle * Math.PI) / 180;
    // Start point so the text's centre lands on the page centre.
    const vx = v.width / 2 - (Math.cos(a) * width) / 2 + (Math.sin(a) * height) / 2;
    const vy = v.height / 2 - (Math.sin(a) * width) / 2 - (Math.cos(a) * height) / 2;
    const u = toUser(v, vx, vy);
    page.drawText(o.text, { x: u.x, y: u.y, size, font, color, opacity, rotate: degrees(o.angle + u.rotate) });
  });
  return save(doc);
}

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Crop by visual margins (points). Changes the crop box; content outside stays in the file. */
export async function cropPages(bytes: Bytes, name: string, m: Margins, ranges: string): Promise<Bytes> {
  const doc = await load(bytes, name);
  const pages = doc.getPages();
  const set = ranges.trim() ? parsePageSet(ranges, pages.length) : null;
  pages.forEach((page, i) => {
    if (set && !set.has(i)) return;
    const v = visualOf(page);
    // visual margins -> user-space margins
    const map: Record<number, Margins> = {
      0: m,
      90: { left: m.top, bottom: m.left, right: m.bottom, top: m.right },
      180: { left: m.right, bottom: m.top, right: m.left, top: m.bottom },
      270: { left: m.bottom, bottom: m.right, right: m.top, top: m.left },
    };
    const u = map[v.rotation] ?? m;
    const w = v.box.width - u.left - u.right;
    const h = v.box.height - u.top - u.bottom;
    if (w < 10 || h < 10) throw new UserError(`The margins are larger than page ${i + 1}.`);
    page.setCropBox(v.box.x + u.left, v.box.y + u.bottom, w, h);
  });
  return save(doc);
}

export const PAGE_SIZES: Record<string, [number, number]> = {
  A3: [841.89, 1190.55],
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
  Letter: [612, 792],
  Legal: [612, 1008],
  Tabloid: [792, 1224],
};

/** Scale every page's content to fit a standard size. Orientation of each page is kept. */
export async function resizePages(bytes: Bytes, name: string, sizeName: string, margin: number): Promise<Bytes> {
  const target = PAGE_SIZES[sizeName];
  if (!target) throw new UserError(`Unknown page size ${sizeName}.`);
  const src = await load(bytes, name);
  const out = await PDFDocument.create({ updateMetadata: false });
  copyInfo(src, out);
  for (const page of src.getPages()) {
    const v = visualOf(page);
    const landscape = v.width > v.height;
    let [tw, th] = landscape ? [target[1], target[0]] : target; // visual target
    // work in user space: swap for 90/270
    if (v.rotation === 90 || v.rotation === 270) [tw, th] = [th, tw];
    const embedded = await out.embedPage(page, {
      left: v.box.x,
      bottom: v.box.y,
      right: v.box.x + v.box.width,
      top: v.box.y + v.box.height,
    });
    const scale = Math.min((tw - 2 * margin) / v.box.width, (th - 2 * margin) / v.box.height);
    const w = v.box.width * scale;
    const h = v.box.height * scale;
    const np = out.addPage([tw, th]);
    np.drawPage(embedded, { x: (tw - w) / 2, y: (th - h) / 2, width: w, height: h });
    np.setRotation(degrees(v.rotation));
  }
  return save(out);
}

// ---------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------

export interface Metadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
}

export async function readMetadata(bytes: Bytes, name: string) {
  const doc = await load(bytes, name);
  const first = doc.getPageCount() ? doc.getPage(0) : null;
  return {
    title: doc.getTitle() ?? "",
    author: doc.getAuthor() ?? "",
    subject: doc.getSubject() ?? "",
    keywords: doc.getKeywords() ?? "",
    creator: doc.getCreator() ?? "",
    producer: doc.getProducer() ?? "",
    created: doc.getCreationDate()?.toISOString() ?? "",
    modified: doc.getModificationDate()?.toISOString() ?? "",
    pages: doc.getPageCount(),
    firstPageSize: first ? first.getSize() : null,
  };
}

export async function setMetadata(bytes: Bytes, name: string, m: Metadata): Promise<Bytes> {
  const doc = await load(bytes, name);
  doc.setTitle(m.title);
  doc.setAuthor(m.author);
  doc.setSubject(m.subject);
  doc.setKeywords(m.keywords.split(/\s*,\s*/).filter(Boolean));
  doc.setCreator(m.creator);
  return save(doc);
}

export async function stripMetadata(bytes: Bytes, name: string): Promise<Bytes> {
  const doc = await load(bytes, name);
  doc.catalog.delete(PDFName.of("Metadata")); // XMP packet
  doc.context.trailerInfo.Info = undefined; // document information dictionary
  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}

// ---------------------------------------------------------------------------
// Images to PDF
// ---------------------------------------------------------------------------

export interface ImageInput {
  name: string;
  bytes: Bytes;
  kind: "jpg" | "png";
}

export async function imagesToPdf(images: ImageInput[], pageSize: string, margin: number): Promise<Bytes> {
  if (images.length === 0) throw new UserError("Add at least one image.");
  const out = await PDFDocument.create({ updateMetadata: false });
  for (const im of images) {
    let img;
    try {
      img = im.kind === "jpg" ? await out.embedJpg(im.bytes) : await out.embedPng(im.bytes);
    } catch (e) {
      throw new UserError(`${im.name} could not be read as an image (${(e as Error).message}).`);
    }
    if (pageSize === "fit") {
      const page = out.addPage([img.width + 2 * margin, img.height + 2 * margin]);
      page.drawImage(img, { x: margin, y: margin, width: img.width, height: img.height });
      continue;
    }
    const base = PAGE_SIZES[pageSize];
    if (!base) throw new UserError(`Unknown page size ${pageSize}.`);
    const [pw, ph] = img.width > img.height ? [base[1], base[0]] : base;
    const scale = Math.min((pw - 2 * margin) / img.width, (ph - 2 * margin) / img.height, 1e9);
    const w = img.width * scale;
    const h = img.height * scale;
    const page = out.addPage([pw, ph]);
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  out.setTitle(stem(images[0].name));
  return save(out);
}

export async function pageCount(bytes: Bytes, name: string): Promise<number> {
  return (await load(bytes, name)).getPageCount();
}
