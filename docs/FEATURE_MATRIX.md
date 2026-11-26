# Feature matrix

Status: **PASS** = implemented and covered by automated tests or a recorded manual test. **PARTIAL** = works with documented limits. **NOT IMPLEMENTED** = not available yet (no button is shown for it).

The iLovePDF catalogue was audited on 2026-11-26 from ilovepdf.com. It lists about 30 tools in 7 groups: Organize, Optimize, Convert to PDF, Convert from PDF, Edit, Security and "PDF Intelligence".

## Organize

| Feature | iLovePDF | PDF Beast 0.1.0 | Notes |
| --- | --- | --- | --- |
| Merge PDF | yes | PASS | Order set by the user |
| Split PDF (ranges, every N, every page) | yes | PASS | |
| Extract pages | yes | PASS | |
| Remove pages | yes | PASS | |
| Rearrange pages | yes (visual) | PARTIAL | Order typed as a list; drag-and-drop thumbnails planned |
| Rotate PDF | yes | PASS | All or selected pages |
| Reverse page order | – | PASS | |
| Duplicate pages | – | PASS | |
| Add blank pages | (in Organize) | PASS | |
| Insert pages from another PDF | (in Organize) | PASS | |
| Crop PDF | yes | PARTIAL | Margins in points; visual crop box planned |
| Resize / change page size | – | PASS | Links and form fields are not carried over |
| Replace selected pages | – | NOT IMPLEMENTED | |
| Compare page sequences / Compare PDF | yes | NOT IMPLEMENTED | |
| Scan to PDF | yes (phone) | NOT IMPLEMENTED | Needs a phone link; out of scope for offline desktop |

## Optimize

| Feature | iLovePDF | PDF Beast | Notes |
| --- | --- | --- | --- |
| Compress (light / recommended / strong) | yes | PASS | Rust engine; never returns a bigger file |
| Lossless optimize | – | PASS | Prunes unused objects, object streams |
| Custom compression (quality, max size) | – | PASS | |
| Remove metadata | – | PASS | Compress option and separate tool |
| Shows original/final size, %, time | yes | PASS | |
| Repair PDF | yes | NOT IMPLEMENTED | |
| OCR (English, Bengali) | yes | NOT IMPLEMENTED | Planned with Tesseract (Apache-2.0) |

## Convert to PDF

| Feature | iLovePDF | PDF Beast | Notes |
| --- | --- | --- | --- |
| JPG / PNG to PDF | yes | PASS | |
| BMP / TIFF / GIF / WebP to PDF | – | PASS | Decoded by the Rust engine |
| Word / PowerPoint / Excel to PDF | yes | NOT IMPLEMENTED | Planned via a locally installed LibreOffice |
| HTML / TXT / RTF / EPUB to PDF | HTML only | NOT IMPLEMENTED | |

## Convert from PDF

| Feature | iLovePDF | PDF Beast | Notes |
| --- | --- | --- | --- |
| PDF to JPG / PNG | yes | PASS | 36–600 DPI, page ranges |
| PDF to text | – | PASS | Scanned pages have no text until OCR exists |
| PDF to Word / PowerPoint / Excel | yes | NOT IMPLEMENTED | |
| PDF to PDF/A | yes | NOT IMPLEMENTED | |
| PDF to TIFF / SVG / HTML / Markdown | Markdown | NOT IMPLEMENTED | |

## Edit

| Feature | iLovePDF | PDF Beast | Notes |
| --- | --- | --- | --- |
| Page numbers | yes | PARTIAL | Latin text only (built-in fonts); Bengali needs font shaping |
| Header / footer | – | PARTIAL | Same font limit |
| Text watermark | yes | PARTIAL | Same font limit; image watermark not yet |
| Edit document details | – | PASS | |
| Edit PDF (add text, images, shapes, drawing) | yes | NOT IMPLEMENTED | |
| Annotations (highlight, notes, ink) | in editor | NOT IMPLEMENTED | |
| PDF forms | yes | NOT IMPLEMENTED | |

## Security

| Feature | iLovePDF | PDF Beast | Notes |
| --- | --- | --- | --- |
| Open password-protected PDFs in the reader | – | PASS | Password never leaves the computer |
| Protect / unlock PDF | yes | NOT IMPLEMENTED | Tools refuse encrypted files with a clear message |
| Redact | yes | NOT IMPLEMENTED | Will be true redaction, never a black box over text |
| Sign / verify signatures | yes | NOT IMPLEMENTED | |

## Reader

| Feature | PDF Beast | Notes |
| --- | --- | --- |
| Continuous scrolling, virtualized | PASS | Only pages near the view are rendered |
| Fit width / fit page / custom zoom, keyboard zoom | PASS | |
| Thumbnails, table of contents, go to page | PASS | |
| Search with highlights | PASS | Matches within a text run; matches split across runs may be missed |
| Text selection and copy | PASS | |
| Multiple tabs, session restore, reading position | PASS | |
| Dark pages, rotate view, full screen | PASS | |
| Document properties | PASS | |
| Drag-and-drop opening, open from command line / file manager | PASS | |
| Two-page and presentation modes | NOT IMPLEMENTED | |
| Print | NOT IMPLEMENTED | |
| Annotations | NOT IMPLEMENTED | |

## Platform and product rules

| Rule | Status |
| --- | --- |
| Free, no premium tier, no ads, no account, no API keys | PASS |
| No network requests, no telemetry | PASS (CSP blocks outside connections; no networking code in the backend) |
| Originals never overwritten | PASS (unique names; refused in backend) |
| Eco / Balanced / Performance / Custom modes | PASS |
| Batch queue with progress, stop, retry, output folder | PASS |
| Pause/resume of running jobs | NOT IMPLEMENTED |
