# Test results

## 2026-11-26, Linux build environment (Ubuntu 24.04, x86_64, 1 CPU, 4 GB RAM)

**Automated**

- Page engine (Vitest): 19 / 19 passed, outputs validated by pdf.js and qpdf 11.9.
- Rust engine (`cargo test --release`): 6 / 6 passed.
- TypeScript type check and production bundle: passed.
- Tauri release build: compiled with no errors. `.deb` bundled (7.1 MB).

**Packaging**

- `.deb` metadata: package `pdf-beast`, depends `libwebkit2gtk-4.1-0, libgtk-3-0`, installs `/usr/bin/pdf-beast`, icons and a desktop launcher with the PDF MIME type. Installed with `apt-get install ./…deb`: OK.

**Manual GUI test (Xvfb)**

| Check | Result |
| --- | --- |
| App launches; window renders | PASS |
| Open `ডেমো sample.pdf` (Bengali name) from the command line | PASS |
| 40-page document renders, page counter correct | PASS |
| Search "keyword": 1,200 matches (40 pages × 30) and in-page highlights | PASS |
| Rotate tool through the native file dialog → `sample_rotated.pdf` | PASS |
| Output: qpdf --check clean, all 40 pages `/Rotate 90`, text intact (pdftotext) | PASS |

## CI (Windows, macOS, Ubuntu)

Pending first run. Results are recorded in the Actions log for each build.
