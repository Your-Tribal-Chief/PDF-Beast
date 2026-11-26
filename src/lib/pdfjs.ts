// pdf.js setup. The legacy build carries polyfills for older system webviews
// (WebKitGTK on Ubuntu 22.04, Safari on macOS 11).
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjs };
export type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

export function openPdf(data: Uint8Array, password?: string) {
  return pdfjs.getDocument({
    data,
    password,
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    isEvalSupported: false, // never run code generated from document content
    enableXfa: false,
    disableAutoFetch: true,
  });
}
