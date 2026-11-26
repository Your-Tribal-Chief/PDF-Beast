# Development plan

## Architecture

- **Shell:** Tauri 2 (Rust). Window, native dialogs, file I/O, drag-and-drop. Minimal permissions; no shell or HTTP plugins.
- **Interface:** React 18 + TypeScript + Tailwind, bundled by Vite. IBM Plex Sans is bundled, so nothing loads from the internet.
- **Reader:** pdf.js 4.10 (legacy build for older system webviews). Virtualized page list, text layer, worker-based parsing. `isEvalSupported: false` so document content never generates code.
- **Page engine:** pdf-lib in a pool of Web Workers (`src/engine`). Pure bytes-in/bytes-out functions, tested headlessly in Node.
- **Native engine:** Rust crate `crates/pdf-engine` (lopdf + image + rayon) for compression and image decoding, with a thread pool sized by the processing mode.
- **Files:** written atomically (temp file + rename); never over the original; unique names on conflict.

## Phases

| Phase | Status |
| --- | --- |
| 1. Research and architecture | Done. iLovePDF catalogue audited; dependencies and licences chosen |
| 2. Desktop foundation (shell, navigation, settings, themes, dialogs, drag-and-drop) | Done |
| 3. Reader | Core done. Missing: two-page and presentation modes, print, annotations |
| 4. Core PDF engine | Done (merge, split, extract, remove, rotate, reorder, compress, resize, watermark, metadata, numbering) |
| 5. Conversion | Partial: images ⇄ PDF, PDF → text. Office conversion not started |
| 6. Advanced (OCR, security, editing, redaction, signatures) | Not started |
| 7. Batch processing | Done for all tools (queue, parallel files, stop, retry). Pause/resume not started |
| 8. Performance and privacy | Privacy done (no network code, strict CSP). Benchmarks pending |
| 9. Full QA | Automated suites in CI; manual GUI test recorded for Linux |
| 10. Cross-platform build | CI workflow written; first run pending |
| 11. Delivery | Pending first green CI run |

## Next up

1. First green CI run and 0.1.0 release.
2. Unlock / protect (qpdf is Apache-2.0 and can be bundled) and true redaction.
3. OCR with Tesseract (English + Bengali language data, Apache-2.0).
4. Office → PDF via a locally installed LibreOffice (detected, not bundled).
5. Visual page organizer (drag thumbnails), annotations in the reader.
6. Bengali-capable stamping (bundled Noto fonts + shaping).
