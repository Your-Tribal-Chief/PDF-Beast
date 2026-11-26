import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import * as ops from "../src/engine/ops";
import { makePdf, pageTexts, qpdfCheck } from "./helpers";

const ok = async (bytes: Uint8Array) => { qpdfCheck(bytes); return PDFDocument.load(bytes); };

describe("organize", () => {
  it("merges in order and keeps text", async () => {
    const out = await ops.merge([{ name: "a.pdf", bytes: await makePdf(2) }, { name: "b.pdf", bytes: await makePdf(3) }]);
    expect((await ok(out)).getPageCount()).toBe(5);
    expect(await pageTexts(out)).toEqual(["Page 1", "Page 2", "Page 1", "Page 2", "Page 3"]);
  });
  it("refuses to merge a single file", async () => {
    await expect(ops.merge([{ name: "a.pdf", bytes: await makePdf(1) }])).rejects.toThrow(/two/);
  });
  it("splits by ranges, every N and all", async () => {
    const src = await makePdf(5);
    const r = await ops.split(src, "doc.pdf", { kind: "ranges", ranges: "1-2, 4-5" });
    expect(r.map((f) => f.name)).toEqual(["doc_pages_1-2.pdf", "doc_pages_4-5.pdf"]);
    expect(await pageTexts(r[1].bytes)).toEqual(["Page 4", "Page 5"]);
    expect((await ops.split(src, "doc.pdf", { kind: "every", every: 2 })).length).toBe(3);
    const all = await ops.split(src, "doc.pdf", { kind: "all" });
    expect(all.length).toBe(5);
    for (const f of all) await ok(f.bytes);
  });
  it("extracts, removes, reorders, reverses, duplicates", async () => {
    const src = await makePdf(4);
    expect(await pageTexts(await ops.extractPages(src, "d.pdf", "3,1"))).toEqual(["Page 3", "Page 1"]);
    expect(await pageTexts(await ops.removePages(src, "d.pdf", "2-3"))).toEqual(["Page 1", "Page 4"]);
    await expect(ops.removePages(src, "d.pdf", "1-4")).rejects.toThrow(/every page/);
    expect(await pageTexts(await ops.reorderPages(src, "d.pdf", "4,2,3,1"))).toEqual(["Page 4", "Page 2", "Page 3", "Page 1"]);
    await expect(ops.reorderPages(src, "d.pdf", "1,2,3")).rejects.toThrow(/Missing: 4/);
    expect(await pageTexts(await ops.reversePages(src, "d.pdf"))).toEqual(["Page 4", "Page 3", "Page 2", "Page 1"]);
    expect(await pageTexts(await ops.duplicatePages(src, "d.pdf", "2", 2))).toEqual(["Page 1", "Page 2", "Page 2", "Page 2", "Page 3", "Page 4"]);
  });
  it("rotates selected pages and accumulates rotation", async () => {
    const src = await makePdf(3, { rotate: [0, 90, 0] });
    const doc = await ok(await ops.rotatePages(src, "d.pdf", 90, "2-3"));
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([0, 180, 90]);
  });
  it("adds blank pages and inserts another PDF", async () => {
    const src = await makePdf(2);
    const withBlank = await ops.addBlankPages(src, "d.pdf", "1", 2);
    expect(await pageTexts(withBlank)).toEqual(["Page 1", "", "", "Page 2"]);
    const ins = await ops.insertPdf(src, "d.pdf", await makePdf(1), "o.pdf", 1);
    expect(await pageTexts(ins)).toEqual(["Page 1", "Page 1", "Page 2"]);
    await expect(ops.insertPdf(src, "d.pdf", src, "o.pdf", 9)).rejects.toThrow(/between 0/);
  });
});

describe("stamping", () => {
  it("adds page numbers that pdf.js can read, on rotated pages too", async () => {
    const src = await makePdf(3, { rotate: [0, 90, 270] });
    const out = await ops.stampText(src, "d.pdf", {
      text: "Page {page} of {total}", position: "bottom-center", size: 11, margin: 24, color: "#333333", startAt: 1, ranges: "",
    });
    await ok(out);
    const t = await pageTexts(out);
    expect(t[0]).toContain("Page 1 of 3");
    expect(t[1]).toContain("Page 2 of 3");
    expect(t[2]).toContain("Page 3 of 3");
  });
  it("rejects text the built-in font can't draw", async () => {
    await expect(ops.stampText(await makePdf(1), "d.pdf", {
      text: "পৃষ্ঠা {page}", position: "bottom-center", size: 11, margin: 24, color: "#000000", startAt: 1, ranges: "",
    })).rejects.toThrow(/Bengali/);
  });
  it("adds a watermark", async () => {
    const out = await ops.watermark(await makePdf(2), "d.pdf", { text: "CONFIDENTIAL", size: 0, opacity: 0.2, angle: 45, color: "#c00000", ranges: "" });
    await ok(out);
    expect((await pageTexts(out))[1]).toContain("CONFIDENTIAL");
  });
});

describe("geometry", () => {
  it("maps visual points correctly for each rotation", () => {
    const box = { x: 0, y: 0, width: 100, height: 200 };
    expect(ops.toUser({ width: 100, height: 200, rotation: 0, box }, 10, 20)).toEqual({ x: 10, y: 20, rotate: 0 });
    // rotated 90: visual is 200 wide x 100 tall; visual bottom-left is user bottom-right
    expect(ops.toUser({ width: 200, height: 100, rotation: 90, box }, 0, 0)).toEqual({ x: 100, y: 0, rotate: 90 });
    expect(ops.toUser({ width: 100, height: 200, rotation: 180, box }, 0, 0)).toEqual({ x: 100, y: 200, rotate: 180 });
    expect(ops.toUser({ width: 200, height: 100, rotation: 270, box }, 0, 0)).toEqual({ x: 0, y: 200, rotate: 270 });
  });
  it("crops using visual margins", async () => {
    const out = await ops.cropPages(await makePdf(1), "d.pdf", { top: 10, right: 20, bottom: 30, left: 40 }, "");
    const box = (await ok(out)).getPage(0).getCropBox();
    expect(box.x).toBeCloseTo(40); expect(box.y).toBeCloseTo(30);
    expect(box.width).toBeCloseTo(595.28 - 60); expect(box.height).toBeCloseTo(841.89 - 40);
  });
  it("resizes to Letter and keeps text", async () => {
    const out = await ops.resizePages(await makePdf(2, { size: [300, 300] }), "d.pdf", "Letter", 0);
    const doc = await ok(out);
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(await pageTexts(out)).toEqual(["Page 1", "Page 2"]);
  });
});

describe("metadata", () => {
  it("sets and strips metadata", async () => {
    const set = await ops.setMetadata(await makePdf(1), "d.pdf", { title: "Thesis", author: "Rahim", subject: "S", keywords: "a, b", creator: "C" });
    const m = await ops.readMetadata(set, "d.pdf");
    expect(m.title).toBe("Thesis"); expect(m.author).toBe("Rahim"); expect(m.pages).toBe(1);
    const stripped = await ops.stripMetadata(set, "d.pdf");
    await ok(stripped);
    const m2 = await ops.readMetadata(stripped, "d.pdf");
    expect(m2.title).toBe(""); expect(m2.author).toBe(""); expect(m2.producer).toBe("");
  });
});

describe("errors", () => {
  it("reports damaged files clearly", async () => {
    await expect(ops.pageCount(new TextEncoder().encode("not a pdf"), "junk.pdf")).rejects.toThrow(/junk.pdf/);
  });
  it("reports password-protected files clearly", async () => {
    // Minimal encrypted trailer: pdf-lib detects /Encrypt and refuses.
    const src = await makePdf(1);
    const doc = await PDFDocument.load(src);
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: "Standard", V: 2, R: 3 });
    const enc = await doc.save({ useObjectStreams: false });
    await expect(ops.pageCount(enc, "locked.pdf")).rejects.toThrow(/password-protected/);
  });
});

describe("images", () => {
  // 1x1 PNG
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  it("builds a PDF from images on A4 and fit-to-image pages", async () => {
    const a4 = await ops.imagesToPdf([{ name: "a.png", bytes: png, kind: "png" }, { name: "b.png", bytes: png, kind: "png" }], "A4", 36);
    expect((await ok(a4)).getPageCount()).toBe(2);
    const fit = await ops.imagesToPdf([{ name: "a.png", bytes: png, kind: "png" }], "fit", 0);
    expect((await ok(fit)).getPage(0).getSize()).toEqual({ width: 1, height: 1 });
    await expect(ops.imagesToPdf([{ name: "x.png", bytes: new Uint8Array([1, 2, 3]), kind: "png" }], "A4", 0)).rejects.toThrow(/x.png/);
  });
});
